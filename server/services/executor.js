import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { applyStep } from '../utils/applyStep.js';
import { validateScenario } from '../utils/validation.js';
import { ensureDirectory } from './file-store.js';
import { createNetworkJournal } from './network-observer.js';
import { createScreenshotReadiness } from './screenshot-readiness.js';
import { createRunContext, runRequest } from './api-engine.js';
import { runScript } from './script-runner.js';
import { REDACTED_VALUE, isSensitiveFieldName } from '../utils/redaction.js';
import { VIDEO_SIZE, resolveVideoEncoder, startVideoRecording } from './video-recorder.js';
import {
  redactRecordedAction,
  redactSensitiveData,
  redactSensitiveLogMessage,
} from '../utils/redaction.js';

const isoNow = () => new Date().toISOString();
const ACTION_TIMEOUT_MS = Number(process.env.STEP_TIMEOUT_MS) || 15_000;
const NAVIGATION_TIMEOUT_MS = Number(process.env.NAVIGATION_TIMEOUT_MS) || 45_000;

function errorMessage(error) {
  return redactSensitiveLogMessage(error instanceof Error ? error.message : String(error));
}

function percentile(values, percentileValue) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.ceil(percentileValue * sorted.length) - 1);
  return sorted[Math.max(0, index)];
}

function numeric(value, fallback, { min = -Infinity, max = Infinity } = {}) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function createBaseResult(scenario, executor = 'local', onLog) {
  const result = {
    runId: randomUUID(),
    scenario: scenario.name,
    type: scenario.type,
    executor,
    status: 'running',
    startedAt: isoNow(),
    finishedAt: null,
    steps: [],
    logs: [],
    artifacts: { screenshots: [], videos: [] },
    metrics: null,
  };
  if (typeof onLog === 'function') {
    Object.defineProperty(result, '_onLog', { value: onLog, enumerable: false });
  }
  return result;
}

function addLog(result, level, message, stepId = undefined, details = undefined) {
  const log = { timestamp: isoNow(), level, message: redactSensitiveLogMessage(message) };
  if (stepId) log.stepId = stepId;
  if (details !== undefined) log.details = redactSensitiveData(details);
  result.logs.push(log);
  result._onLog?.(log);
  return log;
}

function finishResult(result, error = null) {
  result.finishedAt = isoNow();
  if (error) {
    result.status = 'failed';
    result.error = errorMessage(error);
    addLog(result, 'error', result.error);
  } else {
    result.status = result.steps.some((step) => step.status === 'failed') ? 'failed' : 'passed';
  }
  return result;
}

async function fetchWithTiming(fetchFn, url, options = {}, timeoutMs = 30_000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const started = performance.now();
  try {
    const response = await fetchFn(url, { ...options, signal: controller.signal });
    return { response, durationMs: performance.now() - started };
  } finally {
    clearTimeout(timer);
  }
}

function requestOptions(request) {
  const headers = { ...(request.headers || {}) };
  const options = { method: String(request.method || 'GET').toUpperCase(), headers };
  if (request.body !== undefined && request.body !== null && !['GET', 'HEAD'].includes(options.method)) {
    if (typeof request.body === 'string' || request.body instanceof Uint8Array) {
      options.body = request.body;
    } else {
      options.body = JSON.stringify(request.body);
      const hasContentType = Object.keys(headers).some((key) => key.toLowerCase() === 'content-type');
      if (!hasContentType) headers['content-type'] = 'application/json';
    }
  }
  return options;
}

async function executeApiScenario(scenario, result, { fetchFn }) {
  for (const [index, request] of scenario.apiConfig.requests.entries()) {
    const started = performance.now();
    const step = {
      stepId: request.id || `request-${index + 1}`,
      testButton: `${request.method || 'GET'} Request`,
      selectedStep: request.url,
      status: 'running',
      screenshot: null,
      error: null,
      durationMs: 0,
    };
    result.steps.push(step);
    try {
      const { response, durationMs } = await fetchWithTiming(
        fetchFn,
        request.url,
        requestOptions(request),
        numeric(request.timeoutMs, 30_000, { min: 1, max: 300_000 }),
      );
      const text = await response.text();
      const assertions = request.assertions || {};
      if (assertions.status !== undefined && response.status !== Number(assertions.status)) {
        throw new Error(`Expected status ${assertions.status}, received ${response.status}`);
      }
      if (assertions.bodyContains !== undefined && !text.includes(String(assertions.bodyContains))) {
        throw new Error(`Response body does not contain ${JSON.stringify(String(assertions.bodyContains))}`);
      }
      if (assertions.maxResponseMs !== undefined && durationMs > Number(assertions.maxResponseMs)) {
        throw new Error(`Response time ${Math.round(durationMs)}ms exceeds ${assertions.maxResponseMs}ms`);
      }
      step.status = 'passed';
      step.durationMs = Math.round(durationMs);
      step.response = { status: response.status, body: text.slice(0, 5_000) };
      addLog(result, 'success', `✅ ${request.method || 'GET'} ${request.url} returned ${response.status}`, step.stepId);
    } catch (error) {
      step.status = 'failed';
      step.error = errorMessage(error);
      step.durationMs = Math.round(performance.now() - started);
      addLog(result, 'error', `❌ ${request.method || 'GET'} ${request.url}: ${step.error}`, step.stepId);
    }
  }
}

/** One request of a backend suite; `context` carries variables across the chain. */
async function executeBackendRequest(request, result, { fetchFn }, context, sharedHeaders) {
  const started = performance.now();
  const step = {
    stepId: request.id,
    testButton: `${request.method} İstek`,
    selectedStep: request.url,
    name: request.name,
    status: 'running',
    screenshot: null,
    error: null,
    durationMs: 0,
  };
  result.steps.push(step);
  const outcome = await runRequest(request, context, { fetchFn, sharedHeaders });
  step.status = outcome.passed ? 'passed' : 'failed';
  step.error = outcome.error;
  step.http = outcome.detail;
  if (outcome.detail.usedDefaultStatusCheck) addLog(result, 'warning', '⚠️ Kullanıcı doğrulaması yok; varsayılan HTTP 2xx kontrolü uygulandı.', step.stepId);
  if (outcome.detail.retrySuppressed) addLog(result, 'warning', '⚠️ Veri değiştiren istekte yeniden gönderme izni yok; tek deneme yapıldı.', step.stepId);
  if (outcome.detail.recovered) addLog(result, 'warning', `⚠️ İstek ilk denemede geçmedi; ${outcome.detail.attempts}. denemede geçti.`, step.stepId);

  step.durationMs = Math.round(performance.now() - started);
  if (outcome.detail.request?.url) step.selectedStep = outcome.detail.request.url;
  for (const assertion of outcome.detail.assertions || []) {
    addLog(result, assertion.passed ? 'success' : 'error', `${assertion.passed ? '✓' : '✗'} ${assertion.label}${assertion.message ? ` → ${assertion.message}` : ''}`, step.stepId);
  }
  for (const item of outcome.detail.extracted || []) {
    addLog(result, 'info', `↳ {{${item.name}}} = ${item.value}`, step.stepId);
  }
  return step;
}

/** Make one recorded HTTP exchange safe to store. */
function publicExchange(exchange, mask) {
  const headers = (input) => Object.fromEntries(Object.entries(input || {}).map(([key, value]) => [
    key,
    isSensitiveFieldName(key) || /^(cookie|set-cookie|x-api-key|x-internal-key)$/iu.test(key) ? REDACTED_VALUE : mask(value),
  ]));
  const body = (value) => (value ? mask(redactSensitiveData(String(value))) : '');
  return {
    request: { method: exchange.request.method, url: mask(exchange.request.url), headers: headers(exchange.request.headers), ...(exchange.request.body ? { body: body(exchange.request.body) } : {}) },
    ...(exchange.response ? { response: { ...exchange.response, headers: headers(exchange.response.headers), body: body(exchange.response.body) } } : {}),
    ...(exchange.error ? { error: mask(exchange.error) } : {}),
  };
}

/**
 * A script-mode backend suite: the team's own test code, run in an isolated
 * process. Each test() becomes one step with the HTTP calls it made.
 */
async function executeBackendScript(config, result, options) {
  const variables = [...(options.variables || []), ...config.variables.map((variable) => ({ ...variable, secret: false }))];
  const context = createRunContext({ variables });
  const env = Object.fromEntries(variables.map((variable) => [variable.key, variable.value]));
  const outcome = await runScript({
    code: config.script,
    language: config.language,
    allowNative: options.allowNative,
    requireIsolation: options.requireIsolation,
    env,
    timeoutMs: (config.timeoutSec || 120) * 1_000,
    onEvent: (event) => {
      if (event.type === 'secret') context.set(`secret_${Math.random()}`, event.value, { secret: true });
      if (event.type === 'start') addLog(result, 'info', `▶ ${context.mask(event.name)}`, event.id);
      if (event.type === 'test') {
        const text = event.status === 'passed' ? `✓ ${event.name}` : event.status === 'skipped' ? `⏭ ${event.name} (atlandı)` : `✗ ${event.name} → ${event.error}`;
        addLog(result, event.status === 'failed' ? 'error' : event.status === 'skipped' ? 'warning' : 'success', context.mask(text), event.id);
      }
    },
  });
  const mask = (value) => redactSensitiveLogMessage(context.mask(value));
  const toStep = (item, id) => ({
    stepId: id,
    testButton: 'Script testi',
    selectedStep: item.exchanges?.[0] ? `${item.exchanges[0].request.method} ${mask(item.exchanges[0].request.url)}` : '',
    name: mask(item.name),
    status: item.status,
    screenshot: null,
    error: item.error ? mask(item.error) : null,
    durationMs: item.durationMs || 0,
    script: {
      exchanges: (item.exchanges || []).slice(0, 50).map((exchange) => publicExchange(exchange, (value) => context.mask(value))),
      logs: (item.logs || []).slice(0, 200).map((line) => mask(line)),
    },
  });
  const setupFailed = outcome.fatal && !outcome.tests.length;
  if (outcome.setup && (setupFailed || outcome.setup.exchanges.length || outcome.setup.logs.length)) {
    result.steps.push(toStep({ ...outcome.setup, status: setupFailed ? 'failed' : 'passed', error: setupFailed ? outcome.fatal : null }, 'setup'));
  }
  for (const item of outcome.tests) result.steps.push(toStep(item, item.id));
  if (outcome.fatal && !(outcome.setup && setupFailed)) {
    result.steps.push(toStep({ name: outcome.tests.length ? 'Script yarıda kesildi' : 'Script çalıştırılamadı', status: 'failed', error: outcome.fatal, exchanges: [], logs: [] }, 'script-error'));
  }
  if (outcome.fatal) addLog(result, 'error', mask(outcome.fatal));
  if (!outcome.isolated && !options.requireIsolation && (config.language ?? 'javascript') === 'javascript') addLog(result, 'warning', 'Bu Node sürümü izin modelini desteklemiyor; script yalıtımsız çalıştı.');
}

function skipBackendRequest(request, result, reason) {
  result.steps.push({
    stepId: request.id,
    testButton: `${request.method} İstek`,
    selectedStep: request.url,
    name: request.name,
    status: 'skipped',
    screenshot: null,
    error: reason,
    durationMs: 0,
  });
}

async function executeApiObservation(observation, result, session, stepId) {
  const started = performance.now();
  const target = observation.capture === 'payload' ? 'Payload' : 'Response';
  const step = {
    stepId,
    testButton: `API ${target} Observation`,
    selectedStep: observation.url,
    value: observation.capture,
    status: 'running',
    screenshot: null,
    error: null,
    durationMs: 0,
  };
  result.steps.push(step);
  try {
    if (!session?.networkJournal) {
      throw new Error('API observations must follow a browser step in the scenario flow');
    }
    const captured = await session.networkJournal.capture(observation);
    step.status = 'passed';
    step.apiObservation = captured;
    const suffix = captured.capture === 'response' ? ` (${captured.status})` : '';
    addLog(
      result,
      'success',
      `✅ ${captured.method} ${captured.url} ${captured.capture} observed${suffix}`,
      stepId,
      captured,
    );
  } catch (error) {
    step.status = 'failed';
    step.error = errorMessage(error);
    addLog(
      result,
      'error',
      `❌ ${observation.method} ${observation.url} could not be observed: ${step.error}`,
      stepId,
      {
        kind: 'api-observation',
        capture: observation.capture,
        method: observation.method,
        url: observation.url,
      },
    );
  } finally {
    step.durationMs = Math.round(performance.now() - started);
  }
  return step;
}

async function executeSystemScenario(scenario, result, { fetchFn }) {
  for (const [index, check] of scenario.systemConfig.checks.entries()) {
    const started = performance.now();
    const step = {
      stepId: check.id || `check-${index + 1}`,
      testButton: 'System Check',
      selectedStep: check.url,
      name: check.name,
      status: 'running',
      screenshot: null,
      error: null,
      durationMs: 0,
    };
    result.steps.push(step);
    try {
      const { response, durationMs } = await fetchWithTiming(
        fetchFn,
        check.url,
        { method: check.method || 'GET', headers: check.headers || {} },
        numeric(check.timeoutMs, 30_000, { min: 1, max: 300_000 }),
      );
      await response.body?.cancel().catch(() => {});
      const expected = Number(check.expectStatus ?? 200);
      if (response.status !== expected) {
        throw new Error(`Expected status ${expected}, received ${response.status}`);
      }
      step.status = 'passed';
      step.durationMs = Math.round(durationMs);
      step.responseStatus = response.status;
      addLog(result, 'success', `✅ ${check.name} is healthy (${response.status})`, step.stepId);
    } catch (error) {
      step.status = 'failed';
      step.error = errorMessage(error);
      step.durationMs = Math.round(performance.now() - started);
      addLog(result, 'error', `❌ ${check.name}: ${step.error}`, step.stepId);
    }
  }
}

async function takeScreenshot(page, absolutePath, rootDir, result, readiness, timeoutMs) {
  if (readiness) {
    const state = await readiness.wait({ timeoutMs });
    if (!state.ready) addLog(result, 'warning', `⚠️ Screenshot readiness timed out: ${state.reason}. Capturing current page for diagnosis.`);
  }
  await page.screenshot({ path: absolutePath, fullPage: true });
  const relative = path.relative(rootDir, absolutePath).split(path.sep).join('/');
  result.artifacts.screenshots.push(relative);
  return relative;
}

/** Evidence failures must never change the action/assertion verdict. */
async function captureStepScreenshot(page, absolutePath, rootDir, result, step, readiness, timeoutMs) {
  try {
    step.screenshot = await takeScreenshot(page, absolutePath, rootDir, result, readiness, timeoutMs);
    step.screenshotStatus = 'captured';
  } catch (error) {
    step.screenshot = null;
    step.screenshotStatus = 'failed';
    step.screenshotError = errorMessage(error);
    addLog(result, 'warning', `⚠️ Ekran görüntüsü alınamadı: ${step.screenshotError}`, step.stepId);
  }
}

async function openE2eSession(scenario, result, options) {
  const { rootDir, chromium, headless, launchOptions = {} } = options;
  const screenshotDirectory = path.join(rootDir, 'screenshots', scenario.name, result.runId);
  const videoDirectory = path.join(rootDir, 'videos', scenario.name, result.runId);
  await Promise.all([ensureDirectory(screenshotDirectory), ensureDirectory(videoDirectory)]);
  const browser = await chromium.launch({ headless, ...launchOptions });
  // Playwright's built-in recorder is capped at 1 Mbit; it is only the fallback
  // for environments without a usable ffmpeg.
  const highQuality = options.video !== false && Boolean(resolveVideoEncoder());
  const context = await browser.newContext({
    viewport: { ...VIDEO_SIZE },
    ...(options.video !== false && !highQuality ? { recordVideo: { dir: videoDirectory, size: { ...VIDEO_SIZE } } } : {}),
  });
  // Fail fast on a missing element instead of holding the run for Playwright's 30 s default.
  context.setDefaultTimeout?.(ACTION_TIMEOUT_MS);
  context.setDefaultNavigationTimeout?.(NAVIGATION_TIMEOUT_MS);
  const page = await context.newPage();
  const recording = highQuality ? await startVideoRecording(page, { directory: videoDirectory }) : null;
  const video = recording ? null : page.video?.();
  const networkJournal = createNetworkJournal(page);
  const screenshotReadiness = createScreenshotReadiness(page);
  page.on?.('console', (message) => {
    if (message.type?.() !== 'error') return;
    addLog(result, 'error', `[browser] ${message.text?.() || String(message)}`);
  });
  return { browser, context, page, video, recording, screenshotDirectory, networkJournal, screenshotReadiness };
}

async function closeE2eSession(session, result, rootDir) {
  if (!session) return;
  session.screenshotReadiness?.dispose();
  const relative = (file) => path.relative(rootDir, file).split(path.sep).join('/');
  const recorded = await session.recording?.stop().catch(() => null);
  if (recorded) result.artifacts.videos.push(relative(recorded));
  await session.context?.close().catch(() => {});
  if (session.video) {
    try {
      result.artifacts.videos.push(relative(await session.video.path()));
    } catch { /* videos can be disabled by a custom context */ }
  }
  await session.browser?.close().catch(() => {});
}

async function executeE2eStep(scenarioStep, result, options, session, number) {
  const stepStarted = performance.now();
  const stepId = scenarioStep.id || `step-${number}`;
  const publicStep = redactRecordedAction(scenarioStep);
  const stepResult = {
    stepId,
    testButton: publicStep.testButton,
    selectedStep: publicStep.selectedStep,
    value: publicStep.value || '',
    status: 'running',
    screenshot: null,
    error: null,
    durationMs: 0,
  };
  result.steps.push(stepResult);
  try {
    await applyStep(session.page, scenarioStep);
    stepResult.status = 'passed';
  } catch (error) {
    stepResult.status = 'failed';
    stepResult.error = errorMessage(error);
  }
  const filename = `step-${number}-${stepResult.status}.png`;
  await captureStepScreenshot(session.page, path.join(session.screenshotDirectory, filename),
    options.rootDir, result, stepResult, session.screenshotReadiness, stepResult.status === 'failed' ? 3_000 : undefined);
  stepResult.durationMs = Math.round(performance.now() - stepStarted);
  return stepResult;
}

async function executeSpeedScenario(scenario, result, options, stepIdPrefix = 'speed-profile') {
  const { rootDir, chromium, headless, launchOptions = {} } = options;
  const config = scenario.speedConfig;
  const runs = numeric(config.runs, 5, { min: 1, max: 100 });
  const thresholds = config.thresholds || {};
  const screenshotDirectory = path.join(rootDir, 'screenshots', scenario.name, result.runId);
  await ensureDirectory(screenshotDirectory);
  let browser;
  let screenshotReadiness;
  try {
    browser = await chromium.launch({ headless, ...launchOptions });
    const page = await browser.newPage({ viewport: { ...VIDEO_SIZE } });
    screenshotReadiness = createScreenshotReadiness(page);
    const samples = [];
    let successfulRuns = 0;
    for (let index = 0; index < runs; index += 1) {
      const started = performance.now();
      const step = {
        stepId: `${stepIdPrefix}-run-${index + 1}`,
        testButton: 'Speed Run',
        selectedStep: config.url,
        status: 'running',
        screenshot: null,
        error: null,
        durationMs: 0,
      };
      result.steps.push(step);
      try {
        const response = await page.goto(config.url, { waitUntil: 'load' });
        const timing = await page.evaluate(async () => {
          // The load event can precede the browser's first paint. Observe the
          // buffered paint entry instead of reporting a missing FCP as zero.
          const fcp = await new Promise((resolve) => {
            const existing = performance.getEntriesByName('first-contentful-paint')[0];
            if (existing) return resolve(existing.startTime);
            const observer = new PerformanceObserver((list) => {
              const entry = list.getEntries().find((item) => item.name === 'first-contentful-paint');
              if (entry) finish(entry.startTime);
            });
            const timer = setTimeout(() => finish(null), 5_000);
            function finish(value) {
              clearTimeout(timer);
              observer.disconnect();
              resolve(value);
            }
            observer.observe({ type: 'paint', buffered: true });
          });
          const navigation = performance.getEntriesByType('navigation')[0];
          return {
            loadMs: navigation && navigation.loadEventEnd > 0 ? navigation.loadEventEnd - navigation.startTime : null,
            ttfbMs: navigation ? navigation.responseStart - navigation.requestStart : null,
            fcpMs: fcp,
          };
        });
        // Freeze navigation/paint metrics before waiting for screenshot content.
        step.metrics = timing;
        samples.push(timing);
        if (response) step.responseStatus = response.status();
        const violations = [];
        if (step.responseStatus >= 400) violations.push(`HTTP ${step.responseStatus}`);
        for (const metric of ['loadMs', 'ttfbMs', 'fcpMs']) {
          if (!Number.isFinite(timing[metric]) || (metric === 'fcpMs' && timing[metric] <= 0)) {
            violations.push(`${metric} could not be measured`);
          }
        }
        for (const [metric, limit] of Object.entries(thresholds)) {
          if (limit !== undefined && Number.isFinite(timing[metric]) && timing[metric] > Number(limit)) {
            violations.push(`${metric} ${Math.round(timing[metric])}ms > ${limit}ms`);
          }
        }
        if (violations.length) throw new Error(violations.join(', '));
        step.status = 'passed';
        successfulRuns += 1;
        const filename = `${stepIdPrefix}-run-${index + 1}-passed.png`;
        await captureStepScreenshot(page, path.join(screenshotDirectory, filename), rootDir, result, step, screenshotReadiness);
        addLog(result, 'success', `✅ Speed run ${index + 1} met all thresholds`, step.stepId);
      } catch (error) {
        step.status = 'failed';
        step.error = errorMessage(error);
        const filename = `${stepIdPrefix}-run-${index + 1}-failed.png`;
        try {
          await captureStepScreenshot(page, path.join(screenshotDirectory, filename), rootDir, result, step, screenshotReadiness);
        } catch { /* ignore screenshot failures */ }
        addLog(result, 'error', `❌ Speed run ${index + 1}: ${step.error}`, step.stepId);
      } finally {
        step.durationMs = Math.round(performance.now() - started);
      }
    }
    const average = (key) => {
      const values = samples.map((sample) => sample[key]).filter((value) =>
        Number.isFinite(value) && (key !== 'fcpMs' || value > 0));
      return values.length ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length) : null;
    };
    result.metrics = { ...(result.metrics || {}) };
    result.metrics.speed = {
      url: config.url,
      runs,
      successfulRuns,
      measuredRuns: samples.length,
      average: {
        loadMs: average('loadMs'),
        ttfbMs: average('ttfbMs'),
        fcpMs: average('fcpMs'),
      },
      samples,
    };
  } finally {
    screenshotReadiness?.dispose();
    await browser?.close().catch(() => {});
  }
}

async function executeStressScenario(scenario, result, { fetchFn }, stepId = 'stress-run') {
  const config = scenario.stressConfig;
  const concurrency = numeric(config.concurrency, 10, { min: 1, max: 500 });
  const durationSec = numeric(config.durationSec, 10, {
    min: 0.05,
    max: numeric(process.env.MAX_STRESS_DURATION_SEC, 300, { min: 1, max: 3_600 }),
  });
  const rampUpSec = numeric(config.rampUpSec, 0, { min: 0, max: durationSec });
  const maxRequests = numeric(process.env.MAX_STRESS_REQUESTS, 100_000, { min: 1, max: 1_000_000 });
  const requestTimeoutMs = numeric(config.requestTimeoutMs, 30_000, { min: 100, max: 300_000 });
  const startedAt = performance.now();
  const deadline = startedAt + durationSec * 1_000;
  const durations = [];
  let errors = 0;
  let total = 0;

  async function worker(index) {
    const delay = concurrency > 1 ? (rampUpSec * 1_000 * index) / (concurrency - 1) : 0;
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
    while (performance.now() < deadline && total < maxRequests) {
      total += 1;
      try {
        const { response, durationMs } = await fetchWithTiming(
          fetchFn,
          config.url,
          requestOptions(config.request || {}),
          requestTimeoutMs,
        );
        durations.push(durationMs);
        if (!response.ok) errors += 1;
        await response.body?.cancel().catch(() => {});
      } catch {
        errors += 1;
      }
    }
  }

  await Promise.all(Array.from({ length: concurrency }, (_, index) => worker(index)));
  const errorRatePct = total ? (errors / total) * 100 : 100;
  const elapsedMs = performance.now() - startedAt;
  const p95Ms = durations.length ? percentile(durations, 0.95) : null;
  const thresholds = config.thresholds || {};
  const failures = [];
  if (!durations.length) failures.push('No HTTP response could be measured');
  if (thresholds.errorRatePct !== undefined && errorRatePct > Number(thresholds.errorRatePct)) {
    failures.push(`error rate ${errorRatePct.toFixed(2)}% > ${thresholds.errorRatePct}%`);
  }
  if (thresholds.p95Ms !== undefined && p95Ms !== null && p95Ms > Number(thresholds.p95Ms)) {
    failures.push(`p95 ${Math.round(p95Ms)}ms > ${thresholds.p95Ms}ms`);
  }
  const step = {
    stepId,
    testButton: 'Stress Run',
    selectedStep: config.url,
    status: failures.length ? 'failed' : 'passed',
    screenshot: null,
    error: failures.length ? failures.join(', ') : null,
    durationMs: Math.round(elapsedMs),
  };
  step.metrics = {
    totalRequests: total,
    successfulRequests: total - errors,
    errors,
    errorRatePct,
    p50Ms: durations.length ? percentile(durations, 0.5) : null,
    p95Ms,
    p99Ms: durations.length ? percentile(durations, 0.99) : null,
    requestsPerSecond: elapsedMs > 0 ? total / (elapsedMs / 1_000) : 0,
  };
  result.steps.push(step);
  result.metrics = { ...(result.metrics || {}), stress: { url: config.url, ...step.metrics } };
  addLog(
    result,
    failures.length ? 'error' : 'success',
    failures.length ? `❌ Stress thresholds failed: ${step.error}` : `✅ Stress run completed (${total} requests)`,
    step.stepId,
  );
}

/** Express every scenario type as one ordered flow so a single engine runs them all. */
export function scenarioFlow(scenario) {
  if (scenario.type === 'mixed') return scenario.flow;
  if (scenario.type === 'api') {
    return scenario.apiConfig.requests.map((request, index) => ({ id: request.id || `request-${index + 1}`, kind: 'api', request }));
  }
  if (scenario.type === 'backend' && scenario.backendConfig.mode === 'script') {
    return [{ id: 'script', kind: 'script', config: scenario.backendConfig }];
  }
  if (scenario.type === 'backend') {
    return scenario.backendConfig.requests.map((request) => ({ id: request.id, kind: 'http', request }));
  }
  if (scenario.type === 'system') {
    return scenario.systemConfig.checks.map((check, index) => ({ id: check.id || `check-${index + 1}`, kind: 'system', check }));
  }
  if (scenario.type === 'speed') return [{ id: 'speed-profile', kind: 'speed', config: scenario.speedConfig }];
  if (scenario.type === 'stress') return [{ id: 'stress-run', kind: 'stress', config: scenario.stressConfig }];
  return scenario.steps.map((step, index) => ({ id: step.id || `step-${index + 1}`, kind: 'e2e', step }));
}

/** Turkish step names for the run log, matching the labels shown in the UI. */
const STEP_LABELS = Object.freeze({
  'Goto URL': "URL'ye git",
  'Click Button': 'Tıkla',
  'Fill Button': 'Alanı doldur',
  Check: 'İşaretle',
  Uncheck: 'İşareti kaldır',
  'Select Option': 'Seçenek seç',
  'Text Button': 'Metne tıkla',
  'Wait For Timeout': 'Süre bekle',
  'Wait For Load State': 'Yüklenmeyi bekle',
  Scroll: 'Kaydır',
  'Press Key': 'Tuşa bas',
  'Assert Visible': 'Görünürlüğü doğrula',
  'Assert Text': 'Metni doğrula',
});

function flowItemDetail(item) {
  const parts = {
    e2e: () => [STEP_LABELS[item.step.testButton] || item.step.testButton, item.step.selectedStep, redactRecordedAction(item.step).value],
    api: () => [`${item.request.method || 'GET'} isteği`, item.request.url],
    'api-observe': () => [
      `${item.observation.method} trafiğini gözlemle`,
      item.observation.url,
      item.observation.capture === 'payload' ? 'giden veri' : 'gelen yanıt',
    ],
    script: () => ['Script'],
    http: () => [item.request.name, `${item.request.method} ${item.request.url}`],
    system: () => ['Sistem kontrolü', item.check.name, item.check.url],
    speed: () => ['Hız ölçümü', item.config.url],
    stress: () => ['Yük testi', item.config.url],
  }[item.kind]();
  return parts.filter(Boolean).join(' | ');
}

async function executeFlow(scenario, result, options) {
  let e2eSession;
  let e2eNumber = 0;
  // Backend suites share one variable context; a failed critical request skips the rest.
  const backend = scenario.type === 'backend' ? scenario.backendConfig : null;
  const context = backend
    ? createRunContext({ variables: [...(options.variables || []), ...backend.variables] })
    : null;
  let blockedBy = null;
  try {
    for (const [index, item] of scenarioFlow(scenario).entries()) {
      const number = String(index + 1).padStart(2, '0');
      const detail = context ? context.mask(flowItemDetail(item)) : flowItemDetail(item);
      const resultStart = result.steps.length;
      if (blockedBy) {
        skipBackendRequest(item.request, result, `"${blockedBy}" başarısız olduğu için atlandı.`);
        addLog(result, 'warning', `⏭️ Adım ${number} atlandı: ${detail}`, item.id);
        continue;
      }
      addLog(result, 'info', `▶️ Adım ${number} başladı: ${detail}`, item.id);
      if (item.kind === 'e2e') {
        e2eSession ||= await openE2eSession(scenario, result, options);
        e2eNumber += 1;
        await executeE2eStep({ ...item.step, id: item.id || item.step.id }, result, options, e2eSession, e2eNumber);
      } else if (item.kind === 'script') {
        await executeBackendScript(item.config, result, options);
      } else if (item.kind === 'http') {
        const step = await executeBackendRequest(item.request, result, options, context, backend.headers);
        if (step.status === 'failed' && item.request.critical) blockedBy = item.request.name;
      } else if (item.kind === 'api') {
        await executeApiScenario({ apiConfig: { requests: [{ ...item.request, id: item.id }] } }, result, options);
      } else if (item.kind === 'api-observe') {
        await executeApiObservation(item.observation, result, e2eSession, item.id);
      } else if (item.kind === 'system') {
        await executeSystemScenario({ systemConfig: { checks: [{ ...item.check, id: item.id }] } }, result, options);
      } else if (item.kind === 'speed') {
        await executeSpeedScenario({ name: scenario.name, speedConfig: item.config }, result, options, item.id || `speed-${index + 1}`);
      } else if (item.kind === 'stress') {
        await executeStressScenario({ stressConfig: item.config }, result, options, item.id || `stress-${index + 1}`);
      }
      const produced = result.steps.slice(resultStart);
      const failed = produced.find((step) => step.status === 'failed');
      addLog(
        result,
        failed ? 'error' : 'success',
        failed
          ? `❌ Adım ${number} başarısız: ${detail}${failed.error ? ` | Hata: ${failed.error}` : ''}`
          : `✅ Adım ${number} tamamlandı: ${detail}`,
        item.id,
      );
      // Later browser steps depend on prior UI state; stop after the first failure.
      if (failed && item.kind === 'e2e') break;
    }
  } finally {
    await closeE2eSession(e2eSession, result, options.rootDir);
  }
}

async function defaultChromium() {
  const playwright = await import('playwright');
  return playwright.chromium;
}

/**
 * The run engine. It executes a scenario and returns its result; persistence
 * belongs to the caller, which knows the workspace the run is for.
 */
export function createLocalExecutor({
  rootDir = process.cwd(),
  chromium,
  fetch: injectedFetch = globalThis.fetch,
  headless = (process.env.PLAYWRIGHT_HEADLESS ?? process.env.HEADLESS ?? 'true') !== 'false',
  launchOptions = {},
} = {}) {
  async function execute(input, runtimeOptions = {}) {
    const scenario = validateScenario(input);
    const result = createBaseResult(scenario, 'local', runtimeOptions.onLog);
    addLog(result, 'info', `🚀 Test başladı: ${scenario.name}`);
    const fetchFn = runtimeOptions.fetch || injectedFetch;
    const kinds = new Set(scenarioFlow(scenario).map((item) => item.kind));
    const needsBrowser = ['e2e', 'speed', 'api-observe'].some((kind) => kinds.has(kind));
    const needsFetch = ['api', 'system', 'stress', 'http'].some((kind) => kinds.has(kind));
    try {
      if (!fetchFn && needsFetch) throw new Error('This Node.js runtime does not provide fetch');
      await executeFlow(scenario, result, {
        rootDir: runtimeOptions.rootDir || rootDir,
        chromium: runtimeOptions.chromium || chromium || (needsBrowser ? await defaultChromium() : null),
        fetchFn,
        headless: runtimeOptions.headless ?? headless,
        launchOptions: { ...launchOptions, ...(runtimeOptions.launchOptions || {}) },
        video: runtimeOptions.video,
        variables: runtimeOptions.variables,
        allowNative: runtimeOptions.allowNative === true,
        requireIsolation: runtimeOptions.requireIsolation === true,
      });
      finishResult(result);
    } catch (error) {
      finishResult(result, error);
    }

    addLog(
      result,
      result.status === 'passed' ? 'success' : 'error',
      result.status === 'passed'
        ? `🏁 Test başarıyla tamamlandı: ${scenario.name}`
        : `🏁 Test başarısız tamamlandı: ${scenario.name}`,
    );
    return result;
  }

  return { rootDir, execute };
}

/** Entry point of the generated Playwright specs that Jenkins runs. */
export async function executeScenario(scenario, options = {}) {
  return createLocalExecutor({
    rootDir: options.rootDir || process.cwd(),
    chromium: options.chromium,
    fetch: options.fetch,
    headless: options.headless,
  }).execute(scenario, options);
}

export default createLocalExecutor;
