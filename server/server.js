import 'dotenv/config';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import express from 'express';
import cors from 'cors';
import { createCollections } from './storage/collection.js';
import { createAccountService } from './services/accounts.js';
import { createWorkspaces } from './services/workspaces.js';
import { createMediaStore } from './services/media.js';
import { createLocalExecutor } from './services/executor.js';
import { createRecorderHub } from './services/recorder.js';
import { createJenkinsService } from './services/jenkins.js';
import { createRunCoordinator } from './services/runs.js';
import { createRunSharing } from './services/run-sharing.js';
import { createSlackService } from './services/slack.js';
import { createGitHubService } from './services/github.js';
import { createScheduleService } from './services/schedules.js';
import { createAutomationService } from './services/automation.js';
import { createSecretBox, resolveAppSecret } from './services/security.js';
import { claimLegacyMongoData, closeMongoConnection, mongoConfigured } from './services/mongodb.js';
import { ValidationError } from './utils/validation.js';
import { panelPath } from '../shared/panel-url.js';
import { asyncRoute, requireSession, scopeSystemAdmin } from './http.js';
import { adminRoutes } from './routes/admin.js';
import { authRoutes } from './routes/auth.js';
import { accountRoutes } from './routes/account.js';
import { testRoutes } from './routes/tests.js';
import { runRoutes } from './routes/runs.js';
import { backendRoutes } from './routes/backend.js';

export const APP_NAME = 'Gateway-TestSuite';
export const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const truthy = (value) => ['1', 'true', 'yes', 'on'].includes(String(value ?? '').toLowerCase());

function parseOrigins(value) {
  return String(value || 'http://localhost:5173,http://127.0.0.1:5173')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}

/**
 * Compose the Express application. Every stateful dependency is injectable,
 * which keeps integration tests independent of MongoDB, browsers and Jenkins.
 * Passing `rootDir` selects the JSON-file storage engine rooted there.
 */
export function createApp({
  rootDir: configuredRoot,
  executor: injectedExecutor,
  recorders: injectedRecorders,
  jenkinsService: injectedJenkins,
  slack: injectedSlack,
  github: injectedGitHub,
  corsOrigins: configuredOrigins,
  appSecret,
  systemAdminPasswordHash = process.env.SYSTEM_ADMIN_PASSWORD_HASH,
  registrationOpen = !['false', '0', 'off', 'no'].includes(String(process.env.ALLOW_REGISTRATION ?? 'true').toLowerCase()),
  runnerMode = process.env.RUNNER_MODE || 'jenkins',
  clientDir = path.join(PROJECT_ROOT, 'dist'),
  panelUrl = process.env.PANEL_URL,
  hasScreen,
} = {}) {
  const rootDir = path.resolve(configuredRoot || PROJECT_ROOT);
  const engine = mongoConfigured() && !configuredRoot ? 'mongodb' : 'filesystem';
  const dataDir = path.join(rootDir, 'server', 'data');
  const artifactRoot = configuredRoot
    ? path.join(rootDir, 'runtime')
    : path.join(os.tmpdir(), 'gateway-testsuite', 'runs');
  const headlessSetting = process.env.PLAYWRIGHT_HEADLESS ?? process.env.HEADLESS;
  const headless = headlessSetting === undefined ? true : truthy(headlessSetting);
  const corsOrigins = configuredOrigins || parseOrigins(process.env.CORS_ORIGIN);

  const collections = createCollections({ engine, dataDir });
  const media = createMediaStore({ engine, dataDir, index: collections('Media') });
  const secretBox = createSecretBox(appSecret || resolveAppSecret({ dataDir }));
  const workspaces = createWorkspaces({ collections, media, artifactRoot, secretBox });
  const accounts = createAccountService({
    collections,
    systemAdminPasswordHash,
    onFirstUser: engine === 'mongodb'
      ? (user) => claimLegacyMongoData({ workspaceId: user.id, userId: user.id })
      : undefined,
    purgeWorkspace: (workspaceId) => workspaces.purge(workspaceId),
    purgeUser: (userId) => workspaces.purgeUser(userId),
  });
  const executor = injectedExecutor || createLocalExecutor({ rootDir: artifactRoot, headless });
  const recorders = injectedRecorders || createRecorderHub({ rootDir, liveStoreFor: workspaces.liveStoreFor });
  const jenkinsService = injectedJenkins || createJenkinsService();
  const slack = injectedSlack || createSlackService();
  const github = injectedGitHub || createGitHubService();
  const sharing = createRunSharing({ accounts, slack, secretBox });
  const coordinator = createRunCoordinator({
    executor,
    jenkinsService,
    defaultMode: runnerMode,
    onFinished: (finished) => sharing.notifyAfterRun(finished),
  });
  const automation = createAutomationService({
    scenarios: collections('Tests'),
    state: collections('Automation State'),
    accounts,
    workspaces,
    coordinator,
    sharing,
    github,
    secretBox,
  });
  const schedules = createScheduleService({
    scenarios: collections('Tests'), state: collections('Schedule State'),
    accounts, workspaces, coordinator, sharing,
  });
  const session = requireSession({ accounts, workspaces });

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', truthy(process.env.TRUST_PROXY));
  // Below another site (PANEL_URL=https://sirket.com/test-suite) the panel
  // answers with and without that path, so a proxy may remove it or keep it.
  const basePath = panelPath(panelUrl);
  if (basePath) {
    app.use((request, _response, next) => {
      const rest = request.url.slice(basePath.length);
      if (request.url.startsWith(basePath) && /^(?:$|[/?])/u.test(rest)) request.url = rest.startsWith('/') ? rest : `/${rest}`;
      next();
    });
  }
  // Same-origin requests (the API serving its own client) are always allowed;
  // other origins must be listed in CORS_ORIGIN.
  app.use(cors((request, callback) => {
    const origin = request.get('origin');
    let sameOrigin = false;
    try { sameOrigin = Boolean(origin) && new URL(origin).host === request.get('host'); } catch { /* malformed origin */ }
    callback(null, { origin: !origin || sameOrigin || corsOrigins.includes('*') || corsOrigins.includes(origin) });
  }));
  app.use(express.json({ limit: process.env.JSON_BODY_LIMIT || '2mb' }));

  const health = (_request, response) => response.json({
    status: 'ok',
    service: APP_NAME,
    timestamp: new Date().toISOString(),
    uptimeSec: Math.round(process.uptime()),
  });
  app.get('/health', health);
  app.get('/api/health', health);
  app.get('/api/config', (_request, response) => response.json({
    name: APP_NAME,
    registrationOpen,
    storage: engine,
    runnerMode,
    jenkins: { configured: Boolean(jenkinsService.configured) },
  }));

  app.use('/api/auth', authRoutes({ accounts, session, registrationOpen }));
  app.use('/api/admin', session, adminRoutes({ accounts, collections, coordinator, recorders }));
  app.use('/api/account', session, (request, response, next) => {
    if (!request.identity.systemAdmin || (request.method === 'GET' && request.path === '/connections')) return next();
    return response.status(403).json({ message: 'Bu işlem bir çalışma alanı hesabı gerektiriyor.' });
  }, accountRoutes({ accounts, slack, github, secretBox, jenkinsService, recorders }));
  app.use('/api', session, scopeSystemAdmin({ accounts, workspaces }), testRoutes({ recorders, hasScreen }), runRoutes({ coordinator, sharing }), backendRoutes({ coordinator }));
  app.use('/api', asyncRoute(async (request, response) => {
    response.status(404).json({ error: 'Not found', message: 'Not found', path: request.path });
  }));

  // In production the API also serves the built single-page application.
  if (clientDir && fs.existsSync(path.join(clientDir, 'index.html'))) {
    app.use(express.static(clientDir, { index: false, maxAge: '1h' }));
    app.get('*', (_request, response) => response.sendFile(path.join(clientDir, 'index.html')));
  }

  app.use((request, response) => {
    response.status(404).json({ error: 'Not found', message: 'Not found', path: request.path });
  });

  app.use((error, _request, response, _next) => {
    const duplicate = error?.code === 11000;
    const status = duplicate ? 409 : Number(error.statusCode || error.status || (error instanceof ValidationError ? 400 : 500));
    const safeStatus = status >= 400 && status < 600 ? status : 500;
    // 5xx messages come from drivers and the file system (hosts, paths, file
    // names); they stay in the server log. Errors raised on purpose with an
    // explicit status (httpError, upstream 502s) keep their message.
    const expected = Boolean(error?.statusCode || error?.status);
    const message = duplicate ? 'Bu kayıt zaten mevcut.'
      : safeStatus >= 500 && !expected ? 'Sunucuda beklenmeyen bir hata oluştu.'
      : error.message || 'Internal server error';
    if (safeStatus >= 500) console.error(error);
    response.status(safeStatus).json({
      error: message,
      message,
      ...(error.code && !duplicate && (expected || safeStatus < 500) ? { code: error.code } : {}),
      ...(error.details ? { details: error.details } : {}),
    });
  });

  app.locals.services = { schedules, automation, engine, accounts, workspaces, media, executor, recorders, jenkinsService, slack, coordinator };
  app.locals.close = async () => {
    automation.stop();
    schedules.stop();
    await recorders.stopAll?.();
    if (engine === 'mongodb') await closeMongoConnection();
  };
  return app;
}

export function startServer({
  app: appInstance,
  port = Number(process.env.PORT || 5003),
  host = process.env.HOST || '127.0.0.1',
} = {}) {
  const instance = appInstance || createApp();
  // Watch connected GitHub branches only in the real server, never in tests.
  instance.locals.services.automation.start();
  instance.locals.services.schedules.start();
  const httpServer = instance.listen(port, host, () => {
    console.log(`${APP_NAME} backend listening on http://${host}:${port}`);
  });
  // Runs are long-lived requests; never let Node close them mid-test.
  httpServer.requestTimeout = 0;
  httpServer.headersTimeout = 0;
  return { httpServer, app: instance };
}

const executedDirectly = process.argv[1]
  && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (executedDirectly) {
  const { httpServer, app } = startServer();
  const shutdown = (signal) => {
    void app.locals.close?.().finally(() => {
      httpServer.close(() => process.exit(signal === 'SIGTERM' ? 0 : 130));
      httpServer.closeAllConnections?.();
    });
  };
  process.once('SIGTERM', () => shutdown('SIGTERM'));
  process.once('SIGINT', () => shutdown('SIGINT'));
}
