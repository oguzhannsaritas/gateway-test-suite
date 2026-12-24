import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { RESULT_MANIFEST } from './compiler.js';
import { scenarioFlow } from './executor.js';
import { ensureDirectory } from './file-store.js';
import { resolveInside } from '../utils/validation.js';
import {
  redactRecordedAction,
  redactSensitiveData,
  redactSensitiveLogMessage,
  redactSensitiveLogText,
} from '../utils/redaction.js';

function safeArtifactName(value, index) {
  const base = path.basename(String(value || `artifact-${index + 1}`)).replace(/[^A-Za-z0-9._-]+/gu, '-');
  return `${String(index + 1).padStart(3, '0')}-${base || 'artifact'}`;
}

/**
 * Write the artifacts Jenkins returned into the run's working directory and
 * report where each Jenkins path landed, so manifest references can be mapped.
 */
export async function persistJenkinsArtifacts({ rootDir, scenario, completion }) {
  const buildId = Number(completion.buildId);
  const sourceToLocal = new Map();
  const screenshots = [];
  const videos = [];
  const videoHashes = new Set();
  const warnings = [];

  async function persistGroup(files, kind) {
    const directory = resolveInside(rootDir, kind === 'screenshot' ? 'screenshots' : 'videos', scenario.name, `jenkins-${buildId}`);
    await ensureDirectory(directory);
    for (const [index, file] of (files || []).entries()) {
      if (!Buffer.isBuffer(file?.data)) continue;
      if (kind === 'video') {
        // Playwright can attach the same recording under two artifact paths.
        const hash = createHash('sha256').update(file.data).digest('hex');
        if (videoHashes.has(hash)) continue;
        videoHashes.add(hash);
      }
      const target = resolveInside(directory, safeArtifactName(file.fileName, index));
      await fs.writeFile(target, file.data);
      const relative = path.relative(rootDir, target).split(path.sep).join('/');
      sourceToLocal.set(String(file.relativePath || ''), relative);
      sourceToLocal.set(path.posix.basename(String(file.relativePath || '')), relative);
      (kind === 'screenshot' ? screenshots : videos).push(relative);
    }
  }

  for (const [files, kind] of [
    [completion.artifacts?.screenshots, 'screenshot'],
    [completion.artifacts?.videos, 'video'],
  ]) {
    try {
      await persistGroup(files, kind);
    } catch (error) {
      warnings.push(`Jenkins ${kind} persistence failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  const manifestEntry = completion.artifacts?.json?.find((entry) =>
    entry.fileName === RESULT_MANIFEST && entry.json && typeof entry.json === 'object');
  const manifest = manifestEntry?.json?.scenario === scenario.name ? manifestEntry.json : null;
  if (manifestEntry && !manifest) warnings.push('Ignored a Jenkins result manifest for a different scenario');
  if (completion.artifacts?.manifest?.error) {
    warnings.push(`Jenkins artifact retrieval warning: ${completion.artifacts.manifest.error}`);
  }
  return { manifest, screenshots, videos, sourceToLocal, warnings };
}

function sanitizeObservation(value) {
  if (!value || value.kind !== 'api-observation') return null;
  const capture = value.capture === 'payload' ? 'payload' : 'response';
  const response = capture === 'response';
  return {
    kind: 'api-observation',
    capture,
    method: String(value.method || 'GET').slice(0, 16),
    url: String(value.url || '').slice(0, 10_000),
    ...(Object.hasOwn(value, 'data') ? { data: redactSensitiveData(value.data) } : {}),
    truncated: Boolean(value.truncated),
    ...(value.observedAt ? { observedAt: String(value.observedAt).slice(0, 128) } : {}),
    ...(response && Number.isFinite(Number(value.status)) ? { status: Number(value.status) } : {}),
    ...(response && value.statusText ? { statusText: String(value.statusText).slice(0, 256) } : {}),
    ...(response && value.contentType ? { contentType: String(value.contentType).slice(0, 512) } : {}),
  };
}

/** Steps the scenario is expected to produce, used when the manifest is absent. */
function plannedSteps(scenario) {
  return scenarioFlow(scenario).map((item, index) => {
    const stepId = item.id || `step-${index + 1}`;
    if (item.kind === 'e2e') return { stepId, ...item.step };
    if (item.kind === 'api') return { stepId, testButton: `${item.request.method || 'GET'} Request`, selectedStep: item.request.url };
    if (item.kind === 'api-observe') {
      return {
        stepId,
        testButton: `API ${item.observation.capture === 'payload' ? 'Payload' : 'Response'} Observation`,
        selectedStep: item.observation.url,
        value: item.observation.capture,
      };
    }
    if (item.kind === 'system') return { stepId, testButton: 'System Check', selectedStep: item.check.url, value: item.check.name || '' };
    return { stepId, testButton: item.kind === 'speed' ? 'Speed Run' : 'Stress Run', selectedStep: item.config?.url || '' };
  });
}

/** Translate a finished Jenkins build into the application's run result. */
export function jenkinsRunResult(scenario, completion, persisted = {}, { runId = randomUUID() } = {}) {
  const now = new Date().toISOString();
  const manifest = persisted.manifest;
  const passed = (completion.status === 'passed' || completion.success === true) && manifest?.status !== 'failed';
  const localArtifact = (value) => (value
    ? persisted.sourceToLocal?.get(String(value)) || persisted.sourceToLocal?.get(path.posix.basename(String(value))) || null
    : null);

  const sanitizeStep = (step, fallback = {}) => {
    const publicStep = redactRecordedAction({
      testButton: String(step?.testButton || fallback.testButton || 'Step'),
      selectedStep: String(step?.selectedStep ?? fallback.selectedStep ?? ''),
      value: String(step?.value ?? fallback.value ?? ''),
    });
    const observation = sanitizeObservation(step?.apiObservation);
    return {
      stepId: String(step?.stepId || step?.id || fallback.stepId || ''),
      ...publicStep,
      status: ['passed', 'failed'].includes(step?.status) ? step.status : passed ? 'passed' : 'pending',
      screenshot: localArtifact(step?.screenshot),
      error: step?.error ? redactSensitiveLogMessage(String(step.error)).slice(0, 10_000) : null,
      durationMs: Number.isFinite(Number(step?.durationMs)) ? Number(step.durationMs) : 0,
      ...(step?.screenshotStatus ? { screenshotStatus: step.screenshotStatus === 'captured' && localArtifact(step.screenshot) ? 'captured' : 'failed' } : {}),
      ...(step?.screenshotError ? { screenshotError: redactSensitiveLogMessage(String(step.screenshotError)).slice(0, 2000) } : {}),
      ...(step?.screenshot && !localArtifact(step.screenshot) ? { screenshotStatus: 'failed', screenshotError: 'Ekran görüntüsü Jenkins arşivinden alınamadı.' } : {}),
      ...(step?.metrics ? { metrics: step.metrics } : {}),
      ...(observation ? { apiObservation: observation } : {}),
    };
  };

  // The manifest is written by the same run engine, so its steps are authoritative.
  const manifestSteps = Array.isArray(manifest?.steps) ? manifest.steps : [];
  const steps = manifestSteps.length
    ? manifestSteps.map((step) => sanitizeStep(step))
    : plannedSteps(scenario).map((step) => sanitizeStep(null, step));

  const manifestLogs = (Array.isArray(manifest?.logs) ? manifest.logs.slice(-1_000) : []).map((log) => {
    const details = sanitizeObservation(log?.details);
    return {
      timestamp: log?.timestamp || now,
      level: ['info', 'success', 'error', 'warning'].includes(log?.level) ? log.level : 'info',
      ...(log?.stepId ? { stepId: String(log.stepId) } : {}),
      message: redactSensitiveLogMessage(String(log?.message || '')).slice(0, 10_000),
      ...(details ? { details } : {}),
    };
  });
  const lifecycleLogs = manifestLogs.length ? manifestLogs : [
    { timestamp: now, level: 'info', message: `🚀 Test başladı: ${scenario.name}` },
    {
      timestamp: now,
      level: passed ? 'success' : 'error',
      message: passed ? `🏁 Test başarıyla tamamlandı: ${scenario.name}`
        : manifest ? `🏁 Test başarısız tamamlandı: ${scenario.name}` : `⛔ Test çalıştırılamadı: ${scenario.name}`,
    },
  ];
  const warningLogs = (persisted.warnings || []).map((message) => ({
    timestamp: now,
    level: 'warning',
    message: redactSensitiveLogMessage(message),
  }));

  return {
    runId,
    scenario: scenario.name,
    type: scenario.type,
    executor: 'jenkins',
    // Without the engine's manifest a failed build says nothing about the test itself.
    status: passed ? 'passed' : manifest ? 'failed' : 'error',
    jenkinsBuildId: completion.buildId,
    jenkinsBuildUrl: completion.buildUrl,
    startedAt: manifest?.startedAt || now,
    finishedAt: manifest?.finishedAt || now,
    steps,
    logs: [...lifecycleLogs, ...warningLogs],
    consoleText: redactSensitiveLogText(String(completion.consoleText || '').slice(-100_000)),
    artifacts: {
      screenshots: [...new Set([...steps.map((step) => step.screenshot).filter(Boolean), ...(persisted.screenshots || [])])],
      videos: persisted.videos || [],
    },
    ...(manifest?.metrics ? { metrics: manifest.metrics } : {}),
    ...(!passed && !manifest ? { error: 'Jenkins testi başlatamadan durdu. Build kaydını kontrol et.' } : {}),
  };
}
