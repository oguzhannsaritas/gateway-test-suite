import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { compileScenarioSource } from './compiler.js';
import { scenarioFlow } from './executor.js';
import { parseLifecycleLogs } from './jenkins.js';
import { jenkinsRunResult, persistJenkinsArtifacts } from './jenkins-result.js';
import { runBackendOnJenkins } from './jenkins-backend.js';
import { redactSensitiveLogMessage } from '../utils/redaction.js';
import { ValidationError } from '../utils/validation.js';

const RUNNER_MODES = new Set(['auto', 'local', 'jenkins']);
const FINISHED_RETENTION_MS = 60 * 60 * 1_000;

/** Derive each planned step's state from the lifecycle log lines. */
export function statusesFromLifecycleLogs(count, logs = []) {
  const statuses = Array.from({ length: count }, () => 'pending');
  for (const log of logs) {
    const match = String(log?.message || '').match(/Adım\s+(\d+)\s+(başladı|tamamlandı|başarısız|atlandı)/u);
    if (!match) continue;
    const index = Number(match[1]) - 1;
    if (index < 0 || index >= statuses.length) continue;
    statuses[index] = { başladı: 'running', tamamlandı: 'passed', başarısız: 'failed', atlandı: 'skipped' }[match[2]];
  }
  return statuses;
}

function httpError(message, statusCode, code) {
  const error = new Error(message);
  error.statusCode = statusCode;
  if (code) error.code = code;
  return error;
}

/**
 * Starts runs on the local engine or Jenkins, keeps a live snapshot of every
 * run in progress and persists the finished result for its workspace.
 *
 * Capacity is bounded in three places so a burst of users degrades into a
 * visible queue instead of failures: Jenkins queues its own builds, the local
 * engine runs at most `maxLocalRuns` browsers at once, and one user may hold
 * at most `maxRunsPerUser` requests, which execute one at a time in arrival order.
 */
export function createRunCoordinator({
  executor,
  jenkinsService,
  defaultMode = 'auto',
  onFinished,
  maxLocalRuns = Math.max(1, Number(process.env.MAX_LOCAL_RUNS) || 4),
  maxRunsPerUser = Math.max(1, Number(process.env.MAX_RUNS_PER_USER) || 3),
} = {}) {
  const activeRuns = new Map();
  const userLines = new Map();
  const keyOf = (workspaceId, name) => `${workspaceId}:${name}`;

  /** FIFO waiting line whose members always know how many runs are ahead. */
  function createLine() {
    const waiting = [];
    const renumber = () => waiting.forEach((entry, index) => entry.live?.update({ phase: 'queued', queuePosition: index }));
    return {
      waiting,
      join(live) {
        const entry = { live, release: null };
        waiting.push(entry);
        renumber();
        return entry;
      },
      leave(entry) {
        const index = waiting.indexOf(entry);
        if (index >= 0) waiting.splice(index, 1);
        renumber();
      },
    };
  }

  const jenkinsLine = createLine();
  const localLine = createLine();
  let localRunning = 0;

  /** Wait for a free local browser slot; resolves to the function that frees it. */
  async function acquireLocalSlot(live) {
    if (localRunning >= maxLocalRuns) {
      const entry = localLine.join(live);
      await new Promise((resolve) => { entry.release = resolve; });
    } else {
      localRunning += 1;
    }
    live.update({ phase: 'running', queuePosition: null });
    return () => {
      const next = localLine.waiting[0];
      if (next) {
        // Hand the slot straight to the next run so nobody can jump the line.
        localLine.leave(next);
        next.release();
      } else {
        localRunning -= 1;
      }
    };
  }

  function prune() {
    const cutoff = Date.now() - FINISHED_RETENTION_MS;
    for (const [key, run] of activeRuns) {
      if (run.status !== 'running' && new Date(run.updatedAt).getTime() < cutoff) activeRuns.delete(key);
    }
  }

  function snapshot(workspaceId, name, { includePlan = false } = {}) {
    const run = activeRuns.get(keyOf(workspaceId, name));
    return run ? { active: run.status === 'running', ...run, ...(includePlan ? { scenario: run.definition } : {}) } : { active: false, name };
  }

  async function runOnJenkins({ scenario, live, runRoot, owner, workspace, environmentId }) {
    let entry = null;
    const leaveLine = () => {
      if (entry) jenkinsLine.leave(entry);
      entry = null;
    };
    try {
      const callbacks = {
        runId: live.runId,
        owner,
        onQueued: () => { entry ||= jenkinsLine.join(live); },
        onAssigned: ({ buildId, buildUrl }) => {
          leaveLine();
          live.update({ buildId, buildUrl, executor: 'jenkins', phase: 'running', queuePosition: null });
        },
      };
      if (scenario.type === 'backend') {
        return await runBackendOnJenkins({ jenkinsService, scenario, workspace, environmentId, ...callbacks, onStepProgress: (logs) => live.update({ logs }) });
      }
      const completion = await jenkinsService.run({
        ...callbacks,
        name: scenario.name,
        specSource: compileScenarioSource(scenario),
        onProgress: (consoleText) => {
          const logs = parseLifecycleLogs(consoleText);
          if (logs.length) live.update({ logs });
        },
      });
      const persisted = await persistJenkinsArtifacts({ rootDir: runRoot, scenario, completion });
      return jenkinsRunResult(scenario, completion, persisted, { runId: live.runId });
    } finally {
      leaveLine();
    }
  }

  const configuredMode = String(defaultMode).toLowerCase();
  const backendMode = configuredMode === 'local' ? 'local' : 'jenkins';

  function ensureJenkins() {
    if (!jenkinsService.configured) throw httpError('Jenkins is not configured', 503, 'JENKINS_NOT_CONFIGURED');
  }

  function checkUserCapacity(userId, trigger) {
    const line = userLines.get(userId);
    if (!line) return;
    // Automatic jobs have durable queues. Leave them there until the user
    // is free, so their schedulers recheck the saved settings before launch.
    if (trigger?.type === 'github' || trigger?.type === 'schedule') {
      throw httpError('Önceki testin bitmesi bekleniyor.', 429, 'RUN_LIMIT_REACHED');
    }
    if (1 + line.waiting.length >= maxRunsPerUser) {
      throw httpError(`Test sıran dolu (çalışan ve bekleyen toplam ${maxRunsPerUser}). Bir testin bitmesini bekle.`, 429, 'RUN_LIMIT_REACHED');
    }
  }

  async function acquireUserSlot(userId, live) {
    let line = userLines.get(userId);
    if (line) {
      const entry = line.join(live);
      await new Promise((resolve) => { entry.release = resolve; });
      live?.update({ phase: 'starting', queuePosition: null });
    } else {
      line = createLine();
      userLines.set(userId, line);
    }
    return () => {
      const next = line.waiting[0];
      if (next) {
        line.leave(next);
        next.release();
      } else {
        userLines.delete(userId);
      }
    };
  }

  async function tryBackend({ workspace, identity, scenario, environmentId }) {
    checkUserCapacity(identity.userId);
    const releaseUser = await acquireUserSlot(identity.userId);
    try {
      if (backendMode === 'local') {
        return await executor.execute(scenario, { variables: await workspace.environments.resolve(environmentId) });
      }
      ensureJenkins();
      return await runBackendOnJenkins({
        jenkinsService, workspace, scenario, environmentId, runId: randomUUID(), owner: identity.user.username,
      });
    } finally {
      releaseUser();
    }
  }

  async function run({ workspace, identity, scenario, mode: requestedMode, trigger, environment, notify = true, onAccepted }) {
    const backend = scenario.type === 'backend';
    // undefined: use the test's saved default; null or '': run without one.
    const environmentId = backend
      ? (environment === undefined ? (scenario.backendConfig?.environment || null) : (environment || null))
      : null;
    const mode = backend ? backendMode
      : configuredMode === 'jenkins' ? 'jenkins'
      : String(requestedMode || configuredMode || 'jenkins').toLowerCase();
    if (!RUNNER_MODES.has(mode)) throw new ValidationError('Runner mode must be auto, local or jenkins');
    if (mode === 'jenkins') ensureJenkins();

    prune();
    const key = keyOf(workspace.workspaceId, scenario.name);
    if (activeRuns.get(key)?.status === 'running') {
      throw httpError('Bu test zaten çalışıyor. Bitmesini bekle.', 409, 'RUN_IN_PROGRESS');
    }
    checkUserCapacity(identity.userId, trigger);

    const stepCount = scenarioFlow(scenario).length;
    const state = {
      name: scenario.name,
      type: scenario.type,
      runId: randomUUID(),
      status: 'running',
      phase: 'starting',
      queuePosition: null,
      executor: mode === 'jenkins' ? 'jenkins' : 'local',
      stepCount,
      stepStatuses: Array.from({ length: stepCount }, () => 'pending'),
      logs: [{ timestamp: new Date().toISOString(), level: 'info', message: `🚀 Test başladı: ${scenario.name}` }],
      buildId: null,
      buildUrl: null,
      userId: identity.userId,
      startedBy: identity.user.username,
      startedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    Object.defineProperty(state, 'definition', { value: scenario });
    activeRuns.set(key, state);
    const live = {
      runId: state.runId,
      update(changes) {
        Object.assign(state, changes, { updatedAt: new Date().toISOString() });
        if (changes.logs) state.stepStatuses = statusesFromLifecycleLogs(stepCount, state.logs);
      },
    };
    const runRoot = path.join(workspace.artifactRoot, state.runId);
    const slot = acquireUserSlot(identity.userId, live);
    onAccepted?.({ runId: state.runId, name: state.name });
    const releaseUser = await slot;

    try {
      let result;
      let fallbackReason = null;
      if (mode !== 'local' && jenkinsService.configured) {
        try {
          result = await runOnJenkins({ scenario, live, runRoot, workspace, environmentId, owner: identity.user.username });
        } catch (error) {
          // Once Jenkins accepted the build, a local re-run would execute the test twice.
          if (mode === 'jenkins' || error?.code !== 'JENKINS_TRIGGER_REJECTED') throw error;
          fallbackReason = error instanceof Error ? error.message : String(error);
        }
      }
      if (!result) {
        const variables = backend ? await workspace.environments.resolve(environmentId) : undefined;
        const releaseSlot = backend
          ? (live.update({ phase: 'running', queuePosition: null }), () => {})
          : await acquireLocalSlot(live);
        try {
          // The engine emits the complete log stream, starting with its own start line.
          live.update({ executor: 'local', logs: [] });
          result = await executor.execute(scenario, {
            rootDir: runRoot,
            onLog: (log) => live.update({ logs: [...state.logs, log] }),
            ...(backend ? { variables } : {}),
          });
        } finally {
          releaseSlot();
        }
        if (backend) {
          const used = environmentId ? await workspace.environments.get(environmentId).catch(() => null) : null;
          result.environment = used ? { id: used.id, name: used.name } : null;
        }
        result.runId = state.runId;
        if (fallbackReason) result.fallbackReason = fallbackReason;
      }

      // From here on the verdict is known. A storage failure must not turn a
      // passed run into a failed one: it is reported as a warning instead.
      const warn = (message) => ({ timestamp: new Date().toISOString(), level: 'warning', message });
      let evidence;
      try {
        evidence = await workspace.media.ingest(result, { rootDir: runRoot });
      } catch (error) {
        console.error('Koşu kanıtları arşivlenemedi:', error);
        evidence = {
          ...result,
          steps: (result.steps || []).map((step) => ({ ...step, screenshot: null, ...(step.screenshot ? { screenshotStatus: 'failed', screenshotError: 'Kanıt arşivi kullanılamadı.' } : {}) })),
          artifacts: { screenshots: [], videos: [] },
          logs: [...(result.logs || []), warn('⚠️ Kanıtlar arşivlenemedi; sonuç kanıtsız kaydedildi.')],
        };
      }
      const record = {
        ...evidence,
        userId: identity.userId,
        startedBy: identity.user.username,
        ...(trigger ? { trigger } : {}),
      };
      let stored;
      try {
        stored = await workspace.history.add(record);
      } catch (error) {
        console.error('Koşu geçmişe kaydedilemedi:', error);
        stored = { ...record, persisted: false, logs: [...(record.logs || []), warn('⚠️ Koşu geçmişe kaydedilemedi; sonuç yalnızca bu ekranda görünüyor.')] };
      }
      if (stored.persisted === false) state.unsavedResult = stored;
      live.update({
        status: stored.status,
        phase: 'finished',
        logs: stored.logs?.length ? stored.logs : state.logs,
        buildId: stored.jenkinsBuildId ?? state.buildId,
        buildUrl: stored.jenkinsBuildUrl ?? state.buildUrl,
        finishedAt: stored.finishedAt,
      });
      // Engine results carry the exact per-step outcome; prefer it over log parsing.
      if (stored.steps?.length === stepCount) state.stepStatuses = stored.steps.map((step) => step.status);
      if (notify && stored.persisted !== false) void Promise.resolve().then(() => onFinished?.({ identity, workspace, run: stored })).catch(() => {});
      return stored;
    } catch (error) {
      // The test never produced a verdict (Jenkins down, broken agent, deleted
      // environment). Keep it in the history as "could not run": without a
      // record the test would look as if nobody had started it.
      const message = redactSensitiveLogMessage(error instanceof Error ? error.message : String(error)).slice(0, 2_000);
      const finishedAt = new Date().toISOString();
      const used = environmentId ? await workspace.environments?.get(environmentId).catch(() => null) : null;
      const record = {
        runId: state.runId,
        scenario: scenario.name,
        type: scenario.type,
        executor: state.executor,
        status: 'error',
        error: message,
        startedAt: state.startedAt,
        finishedAt,
        steps: [],
        logs: [...state.logs, { timestamp: finishedAt, level: 'error', message: `⛔ Test çalıştırılamadı: ${message}` }],
        artifacts: { screenshots: [], videos: [] },
        ...(state.buildId ? { jenkinsBuildId: state.buildId, jenkinsBuildUrl: state.buildUrl } : {}),
        ...(backend ? { environment: used ? { id: used.id, name: used.name } : null } : {}),
        userId: identity.userId,
        startedBy: identity.user.username,
        ...(trigger ? { trigger } : {}),
      };
      const saved = await Promise.resolve().then(() => workspace.history.add(record)).then(() => true, (failure) => {
        console.error('Çalıştırılamayan koşu geçmişe kaydedilemedi:', failure);
        return false;
      });
      live.update({ status: 'error', phase: 'finished', error: message, logs: record.logs, finishedAt });
      if (notify && saved) void Promise.resolve().then(() => onFinished?.({ identity, workspace, run: record })).catch(() => {});
      // Hidden, so that logging the error does not print the whole record.
      if (saved && error instanceof Error) Object.defineProperty(error, 'run', { value: record, configurable: true });
      throw error;
    } finally {
      releaseUser();
      await fs.rm(runRoot, { recursive: true, force: true }).catch(() => {});
    }
  }

  /** Runs currently in progress for one workspace. */
  function activeCount(workspaceId) {
    let count = 0;
    for (const [key, run] of activeRuns) {
      if (run.status === 'running' && key.startsWith(`${workspaceId}:`)) count += 1;
    }
    return count;
  }

  function activeBackendRuns(workspaceId) {
    const rows = [];
    for (const [key, run] of activeRuns) {
      if (key.startsWith(`${workspaceId}:`) && run.type === 'backend' && run.status === 'running') {
        const { name, runId, phase, stepStatuses, buildId } = run;
        rows.push({ name, runId, phase, stepStatuses, buildId });
      }
    }
    return rows;
  }

  return { run, tryBackend, snapshot, activeCount, activeBackendRuns };
}

export default createRunCoordinator;
