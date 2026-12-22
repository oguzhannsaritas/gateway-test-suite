import path from 'node:path';
import { fileURLToPath } from 'node:url';
import axios from 'axios';
import { validateScenarioName } from '../utils/validation.js';
import { redactSensitiveLogMessage } from '../utils/redaction.js';

const sleepDefault = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

function numberEnv(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

function errorStatus(error) {
  return Number(error?.response?.status ?? error?.status ?? 0);
}

export function parseLifecycleLogs(consoleText, fallbackTimestamp = new Date().toISOString()) {
  const marker = /(?:⚠️|⏭️|🚀 Test başladı|▶️ Adım \d+ başladı|✅ Adım \d+ tamamlandı|❌ Adım \d+ başarısız|🏁 Test (?:başarıyla|başarısız) tamamlandı)/u;
  return String(consoleText || '').split(/\r?\n/u).flatMap((raw) => {
    let timestamped = raw.match(/^\[([^\]]+)\]\s*(.*)$/u);
    const nested = timestamped?.[2]?.match(/^\[([^\]]+)\]\s*(.*)$/u);
    if (nested && Number.isFinite(Date.parse(nested[1]))) timestamped = nested;
    const message = redactSensitiveLogMessage(String(timestamped?.[2] ?? raw).trim());
    if (!marker.test(message)) return [];
    const parsedTimestamp = timestamped?.[1] ? new Date(timestamped[1]) : null;
    const timestamp = parsedTimestamp && !Number.isNaN(parsedTimestamp.getTime())
      ? parsedTimestamp.toISOString()
      : fallbackTimestamp;
    const level = message.startsWith('❌') || message.includes('başarısız tamamlandı')
      ? 'error'
      : /^[⚠⏭]/u.test(message) ? 'warning'
      : message.startsWith('✅') || message.includes('başarıyla tamamlandı')
        ? 'success'
        : 'info';
    return [{ timestamp, level, message }];
  });
}

export class JenkinsTimeoutError extends Error {
  constructor(message) {
    super(message);
    this.name = 'JenkinsTimeoutError';
    this.code = 'JENKINS_TIMEOUT';
  }
}

export class JenkinsQueueError extends Error {
  constructor(message, code = 'JENKINS_QUEUE_ERROR') {
    super(message);
    this.name = 'JenkinsQueueError';
    this.code = code;
  }
}

const ARTIFACT_TYPES = Object.freeze({
  '.json': { contentType: 'application/json', kind: 'json' },
  '.png': { contentType: 'image/png', kind: 'screenshot' },
  '.jpg': { contentType: 'image/jpeg', kind: 'screenshot' },
  '.jpeg': { contentType: 'image/jpeg', kind: 'screenshot' },
  '.webp': { contentType: 'image/webp', kind: 'screenshot' },
  '.webm': { contentType: 'video/webm', kind: 'video' },
  '.mp4': { contentType: 'video/mp4', kind: 'video' },
});

function safeArtifactPath(value) {
  const relativePath = String(value ?? '');
  if (!relativePath || relativePath.length > 2_000) return null;
  if (relativePath.startsWith('/') || relativePath.includes('\\')) return null;
  if (/[\u0000-\u001F\u007F]/u.test(relativePath)) return null;
  const segments = relativePath.split('/');
  if (segments.some((segment) => !segment || segment === '.' || segment === '..')) return null;
  const normalized = path.posix.normalize(relativePath);
  if (normalized !== relativePath || normalized.startsWith('../')) return null;
  const type = ARTIFACT_TYPES[path.posix.extname(normalized).toLowerCase()];
  if (!type) return null;
  return {
    relativePath: normalized,
    fileName: path.posix.basename(normalized),
    contentType: type.contentType,
    kind: type.kind,
  };
}

function encodedArtifactPath(relativePath) {
  return relativePath.split('/').map((segment) => encodeURIComponent(segment)).join('/');
}

function hasPrefix(buffer, bytes) {
  return buffer.length >= bytes.length && bytes.every((value, index) => buffer[index] === value);
}

function validateArtifactData(buffer, artifact) {
  if (artifact.kind === 'json') {
    try {
      const text = buffer.toString('utf8').replace(/^\uFEFF/u, '');
      return { accepted: true, json: JSON.parse(text) };
    } catch {
      return { accepted: false, reason: 'invalid-json' };
    }
  }
  const extension = path.posix.extname(artifact.relativePath).toLowerCase();
  if (extension === '.png' && hasPrefix(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return { accepted: true };
  }
  if (['.jpg', '.jpeg'].includes(extension) && hasPrefix(buffer, [0xff, 0xd8, 0xff])) {
    return { accepted: true };
  }
  if (extension === '.webp'
    && buffer.length >= 12
    && buffer.subarray(0, 4).toString('ascii') === 'RIFF'
    && buffer.subarray(8, 12).toString('ascii') === 'WEBP') {
    return { accepted: true };
  }
  if (extension === '.webm' && hasPrefix(buffer, [0x1a, 0x45, 0xdf, 0xa3])) {
    return { accepted: true };
  }
  if (extension === '.mp4' && buffer.length >= 12 && buffer.subarray(4, 8).toString('ascii') === 'ftyp') {
    return { accepted: true };
  }
  return { accepted: false, reason: 'content-signature-mismatch' };
}

/** JENKINS_JOB_URL is enough; the two endpoint URLs are derived from it. */
function jobEndpoint(suffix, explicit) {
  if (explicit) return explicit;
  const job = String(process.env.JENKINS_JOB_URL || '').trim().replace(/\/+$/u, '');
  return job ? `${job}/${suffix}` : undefined;
}

/**
 * A Jenkins on this machine can copy the application straight from disk; a
 * remote Jenkins checks the repository out itself (see Jenkinsfile).
 */
function defaultSourceDir(buildUrl) {
  if (process.env.JENKINS_SOURCE_DIR !== undefined) return process.env.JENKINS_SOURCE_DIR.trim();
  try {
    const { hostname } = new URL(String(buildUrl));
    if (['localhost', '127.0.0.1', '[::1]'].includes(hostname)) {
      return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
    }
  } catch { /* not configured */ }
  return '';
}

export function createJenkinsService({
  buildUrl = jobEndpoint('buildWithParameters', process.env.JENKINS_URL),
  lastBuildUrl = jobEndpoint('lastBuild/api/json', process.env.JENKINS_LAST_BUILD_URL),
  user = process.env.JENKINS_USER,
  token = process.env.JENKINS_TOKEN,
  sourceDir,
  http = axios,
  sleep = sleepDefault,
  initialDelayMs = numberEnv(process.env.JENKINS_INITIAL_DELAY_MS, 2_000),
  pollIntervalMs = numberEnv(process.env.JENKINS_POLL_INTERVAL_MS, 1_500),
  // A busy Jenkins queues builds; waiting is normal, so the bound is generous.
  queueTimeoutMs = numberEnv(process.env.JENKINS_QUEUE_TIMEOUT_MS, 6 * 60 * 60 * 1_000),
  runTimeoutMs = numberEnv(process.env.JENKINS_RUN_TIMEOUT_MS, 30 * 60 * 1_000),
  // Explicit attempt count; when omitted the timeouts above decide.
  maxAttempts,
  requestTimeoutMs = numberEnv(process.env.JENKINS_REQUEST_TIMEOUT_MS, 10_000),
  maxArtifactCount = numberEnv(process.env.JENKINS_ARTIFACT_MAX_COUNT, 200),
  maxArtifactFileBytes = numberEnv(process.env.JENKINS_ARTIFACT_MAX_FILE_BYTES, 20 * 1024 * 1024),
  maxArtifactTotalBytes = numberEnv(process.env.JENKINS_ARTIFACT_MAX_TOTAL_BYTES, 50 * 1024 * 1024),
} = {}) {
  const configured = Boolean(buildUrl && lastBuildUrl);
  const attemptsFor = (timeoutMs) => maxAttempts ?? Math.max(1, Math.ceil(timeoutMs / Math.max(1, pollIntervalMs)));
  const queueAttempts = attemptsFor(queueTimeoutMs);
  const auth = user && token ? { username: user, password: token } : undefined;
  const requestConfig = () => ({ ...(auth ? { auth } : {}), timeout: requestTimeoutMs });

  function ensureConfigured() {
    if (!configured) {
      const error = new Error('Jenkins is not configured');
      error.code = 'JENKINS_NOT_CONFIGURED';
      throw error;
    }
  }

  function trustedUrl(candidate, base = buildUrl) {
    let parsed;
    let trustedOrigin;
    try {
      parsed = new URL(String(candidate), String(base));
      trustedOrigin = new URL(String(buildUrl)).origin;
    } catch {
      throw new JenkinsQueueError('Jenkins returned an invalid correlation URL');
    }
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.origin !== trustedOrigin) {
      throw new JenkinsQueueError('Jenkins correlation URL must use the configured Jenkins origin');
    }
    parsed.username = '';
    parsed.password = '';
    parsed.search = '';
    parsed.hash = '';
    return parsed;
  }

  function withTrailingSlash(url) {
    const value = String(url);
    return value.endsWith('/') ? value : `${value}/`;
  }

  function jobBaseUrl() {
    const fromLastBuild = String(lastBuildUrl).replace(/\/lastBuild\/api\/json\/?(?:\?.*)?$/u, '');
    if (fromLastBuild !== lastBuildUrl) return fromLastBuild;
    return String(buildUrl).replace(/\/buildWithParameters\/?(?:\?.*)?$/u, '');
  }

  function exactBuildUrl(buildId, suppliedUrl) {
    const id = Number(buildId);
    if (!Number.isInteger(id) || id < 0) throw new JenkinsQueueError('Jenkins build id is invalid');
    if (!suppliedUrl) return `${jobBaseUrl()}/${encodeURIComponent(id)}/`;
    const parsed = trustedUrl(suppliedUrl);
    const segments = parsed.pathname.split('/').filter(Boolean);
    if (segments.at(-1) !== String(id)) {
      throw new JenkinsQueueError('Jenkins executable URL does not match its build number');
    }
    return withTrailingSlash(parsed.toString());
  }

  async function getLastBuildInfo() {
    ensureConfigured();
    const response = await http.get(lastBuildUrl, {
      ...requestConfig(),
      params: {
        tree: 'id,number,timestamp,queueId,actions[parameters[name,value]]',
      },
    });
    const id = Number(response.data?.id ?? response.data?.number);
    if (!Number.isFinite(id)) throw new Error('Jenkins lastBuild response did not contain a build id');
    return { ...response.data, id };
  }

  async function getLastBuildId() {
    return (await getLastBuildInfo()).id;
  }

  async function triggerBuild({ name, specSource, runId, owner, backendCredentialId } = {}) {
    ensureConfigured();
    const testName = validateScenarioName(name);
    const params = { TEST_NAME: testName };
    if (runId) params.RUN_ID = String(runId);
    if (owner) params.RUN_OWNER = String(owner).slice(0, 80);
    const source = sourceDir ?? defaultSourceDir(buildUrl);
    if (source) params.SOURCE_DIR = String(source);
    if (specSource) params.SCENARIO_B64 = Buffer.from(String(specSource), 'utf8').toString('base64');
    if (backendCredentialId !== undefined) {
      params.RUN_KIND = 'backend';
      params.BACKEND_CREDENTIAL_ID = backendCredentialId || '';
    }
    const body = new URLSearchParams(params).toString();
    let response;
    try {
      response = await http.post(buildUrl, body, {
        ...requestConfig(),
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        maxRedirects: 0,
        validateStatus: (status) => status >= 200 && status < 400,
      });
    } catch (error) {
      // Only explicit rejection or failure to connect proves no build was submitted.
      const rejected = [400, 401, 403, 404, 405, 422].includes(errorStatus(error))
        || ['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN'].includes(error.code);
      const failure = new JenkinsQueueError(rejected ? 'Jenkins işi başlatılamadı.' : 'Jenkins işi almış olabilir.',
        rejected ? 'JENKINS_TRIGGER_REJECTED' : 'JENKINS_TRIGGER_UNCERTAIN');
      failure.statusCode = 502;
      throw failure;
    }
    const location = response.headers?.location ?? response.headers?.Location ?? null;
    const queueUrl = location ? withTrailingSlash(trustedUrl(location).toString()) : null;
    return {
      status: response.status,
      queueUrl,
      params,
    };
  }

  /**
   * Poll the queue item created by this trigger. Jenkins exposes the exact
   * executable number on the queue item's Remote API once an executor starts.
   */
  async function waitForQueueBuild(queueUrl, { onQueued } = {}) {
    ensureConfigured();
    const queueRoot = withTrailingSlash(trustedUrl(queueUrl).toString());
    const queueApiUrl = `${queueRoot}api/json`;
    let lastLookupError = null;
    for (let attempt = 0; attempt < queueAttempts; attempt += 1) {
      let response;
      try {
        response = await http.get(queueApiUrl, {
          ...requestConfig(),
          params: { tree: 'id,cancelled,why,executable[number,url]' },
        });
      } catch (error) {
        // A queue item with an issued Location is the only reliable correlation
        // key. Never silently switch to lastBuild if this exact lookup fails.
        lastLookupError = error;
        if (attempt < queueAttempts - 1) {
          await sleep(pollIntervalMs);
          continue;
        }
        throw new JenkinsQueueError(
          `Unable to read Jenkins queue item: ${lastLookupError.message || String(lastLookupError)}`,
          'JENKINS_QUEUE_LOOKUP_FAILED',
        );
      }
      if (response.data?.cancelled) {
        throw new JenkinsQueueError('Jenkins queue item was cancelled', 'JENKINS_QUEUE_CANCELLED');
      }
      const buildId = Number(response.data?.executable?.number);
      if (Number.isInteger(buildId) && buildId >= 0) {
        return {
          buildId,
          buildUrl: exactBuildUrl(buildId, response.data.executable.url),
          queueUrl: queueRoot,
          correlation: 'queue',
        };
      }
      await onQueued?.({ why: response.data?.why ? String(response.data.why) : null });
      if (attempt < queueAttempts - 1) await sleep(pollIntervalMs);
    }
    throw new JenkinsTimeoutError('Timed out waiting for the Jenkins queue item to receive an executable');
  }

  function parameterValue(buildInfo, name) {
    for (const action of buildInfo?.actions || []) {
      const parameter = action?.parameters?.find((item) => item?.name === name);
      if (parameter) return parameter.value;
    }
    return undefined;
  }

  /**
   * Compatibility fallback for controllers/proxies that omit Location. A
   * pre-trigger snapshot and monotonic build number prevent selecting an old
   * build; exposed parameters are also matched when Jenkins returns them.
   * Concurrent identical builds remain inherently ambiguous, which is why the
   * queue Location path above is always preferred.
   */
  async function waitForNewBuild(previousBuildId = null, expected = {}) {
    if (initialDelayMs) await sleep(initialDelayMs);
    for (let attempt = 0; attempt < queueAttempts; attempt += 1) {
      const info = await getLastBuildInfo();
      const isNew = previousBuildId === null ? true : info.id > Number(previousBuildId);
      const observedName = parameterValue(info, 'TEST_NAME');
      const observedSpec = parameterValue(info, 'SCENARIO_B64');
      const parametersMatch = (expected.name === undefined
        || observedName === undefined
        || observedName === expected.name)
        && (expected.specBase64 === undefined
          || observedSpec === undefined
          || observedSpec === expected.specBase64)
        && (expected.runId === undefined || parameterValue(info, 'RUN_ID') === expected.runId);
      if (isNew && parametersMatch) return info.id;
      if (attempt < queueAttempts - 1) await sleep(pollIntervalMs);
    }
    throw new JenkinsTimeoutError('Timed out waiting for Jenkins to assign a new build id');
  }

  /**
   * Follow one build to completion. The console is re-read on every poll and
   * handed to onProgress, which is what keeps the live run view in step.
   */
  async function waitForJenkinsSuccess(buildId, { buildUrl: suppliedBuildUrl, onProgress } = {}) {
    ensureConfigured();
    const buildRoot = exactBuildUrl(buildId, suppliedBuildUrl);
    const consoleUrl = `${buildRoot}consoleText`;
    const attempts = attemptsFor(runTimeoutMs);
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      const response = await http.get(consoleUrl, { ...requestConfig(), responseType: 'text' });
      const consoleText = typeof response.data === 'string' ? response.data : String(response.data || '');
      await onProgress?.(consoleText);
      if (consoleText.includes('Finished: SUCCESS')) {
        return { success: true, status: 'passed', consoleText, consoleUrl };
      }
      if (/Finished: (?:FAILURE|ABORTED|UNSTABLE)/u.test(consoleText)) {
        return { success: false, status: 'failed', consoleText, consoleUrl };
      }
      if (attempt < attempts - 1) await sleep(pollIntervalMs);
    }
    throw new JenkinsTimeoutError(`Timed out waiting for Jenkins build ${buildId}`);
  }

  async function waitForBackendBuild(buildId, buildRoot, onProgress) {
    const attempts = attemptsFor(runTimeoutMs);
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      const { data } = await http.get(`${buildRoot}api/json`, {
        ...requestConfig(), params: { tree: 'building,result' },
      });
      if (onProgress && data?.building) {
        const consolePage = await http.get(`${buildRoot}consoleText`, { ...requestConfig(), responseType: 'text' }).catch(() => null);
        if (consolePage) onProgress(consolePage.data);
      }
      if (data?.building === false && data.result) {
        const success = data.result === 'SUCCESS';
        return { success, status: success ? 'passed' : 'failed' };
      }
      if (attempt < attempts - 1) await sleep(pollIntervalMs);
    }
    throw new JenkinsTimeoutError(`Timed out waiting for Jenkins build ${buildId}`);
  }

  async function discoverArtifacts(buildId, { buildUrl: suppliedBuildUrl } = {}) {
    ensureConfigured();
    const buildRoot = exactBuildUrl(buildId, suppliedBuildUrl);
    const response = await http.get(`${buildRoot}api/json`, {
      ...requestConfig(),
      params: { tree: 'artifacts[fileName,relativePath]' },
    });
    const accepted = [];
    const skipped = [];
    const artifacts = Array.isArray(response.data?.artifacts) ? response.data.artifacts : [];
    for (const raw of artifacts) {
      if (accepted.length >= maxArtifactCount) {
        skipped.push({ relativePath: null, reason: 'artifact-count-limit' });
        break;
      }
      const safe = safeArtifactPath(raw?.relativePath);
      if (!safe) {
        skipped.push({ relativePath: null, reason: 'unsafe-or-unsupported-path' });
        continue;
      }
      accepted.push({
        ...safe,
        url: `${buildRoot}artifact/${encodedArtifactPath(safe.relativePath)}`,
      });
    }
    return { buildRoot, artifacts: accepted, skipped };
  }

  async function listArtifacts(buildId, options = {}) {
    return (await discoverArtifacts(buildId, options)).artifacts;
  }

  async function downloadArtifacts(buildId, options = {}) {
    const discovered = await discoverArtifacts(buildId, options);
    const files = [];
    const json = [];
    const screenshots = [];
    const videos = [];
    const skipped = [...discovered.skipped];
    let totalBytes = 0;

    for (const artifact of discovered.artifacts) {
      const remaining = maxArtifactTotalBytes - totalBytes;
      if (remaining <= 0) {
        skipped.push({ relativePath: artifact.relativePath, reason: 'aggregate-size-limit' });
        continue;
      }
      const responseLimit = Math.min(maxArtifactFileBytes, remaining);
      let response;
      try {
        response = await http.get(artifact.url, {
          ...requestConfig(),
          responseType: 'arraybuffer',
          maxContentLength: responseLimit,
          maxBodyLength: responseLimit,
        });
      } catch (error) {
        skipped.push({
          relativePath: artifact.relativePath,
          reason: errorStatus(error) ? `http-${errorStatus(error)}` : 'download-failed',
        });
        continue;
      }
      const declaredLength = Number(response.headers?.['content-length']);
      const data = Buffer.isBuffer(response.data) ? response.data : Buffer.from(response.data || []);
      if ((Number.isFinite(declaredLength) && declaredLength > responseLimit)
        || data.length > responseLimit) {
        skipped.push({ relativePath: artifact.relativePath, reason: 'file-size-limit' });
        continue;
      }
      const validation = validateArtifactData(data, artifact);
      if (!validation.accepted) {
        skipped.push({ relativePath: artifact.relativePath, reason: validation.reason });
        continue;
      }
      totalBytes += data.length;
      const metadata = {
        fileName: artifact.fileName,
        relativePath: artifact.relativePath,
        size: data.length,
        contentType: artifact.contentType,
        kind: artifact.kind,
        url: artifact.url,
      };
      const file = { ...metadata, data };
      files.push(file);
      if (artifact.kind === 'json') json.push({ ...metadata, json: validation.json });
      if (artifact.kind === 'screenshot') screenshots.push(file);
      if (artifact.kind === 'video') videos.push(file);
    }

    const manifest = {
      buildId: Number(buildId),
      buildUrl: discovered.buildRoot,
      totalBytes,
      files: files.map(({ data: _data, ...metadata }) => metadata),
      skipped,
    };
    return { manifest, files, json, screenshots, videos };
  }

  function emptyArtifactResult(buildId, buildRoot, error) {
    return {
      manifest: {
        buildId: Number(buildId),
        buildUrl: buildRoot,
        totalBytes: 0,
        files: [],
        skipped: [{ relativePath: null, reason: 'artifact-retrieval-failed' }],
        error: error?.message || String(error),
      },
      files: [],
      json: [],
      screenshots: [],
      videos: [],
    };
  }

  // A lost POST response leaves the job in an unknown state. Search recent
  // builds by the unique panel run ID, even if newer jobs have already started.
  async function recoverBuild(runId, attempts) {
    for (let attempt = 0; runId && attempt < attempts; attempt++) {
      const response = await http.get(`${jobBaseUrl()}/api/json`, {
        ...requestConfig(), params: { tree: 'builds[number,actions[parameters[name,value]]]{0,100}' },
      }).catch(() => null);
      const match = response?.data?.builds?.find((build) => parameterValue(build, 'RUN_ID') === runId);
      if (match && Number.isInteger(match.number)) {
        return { buildId: match.number, buildUrl: exactBuildUrl(match.number), correlation: 'run-id', queueUrl: null };
      }
      if (attempt + 1 < attempts) await sleep(pollIntervalMs);
    }
    throw new JenkinsQueueError(`Jenkins koşusu doğrulanamadı (${runId || 'RUN_ID yok'}). Jenkins iş geçmişini kontrol edin.`, 'JENKINS_TRIGGER_UNCERTAIN');
  }

  async function run({ name, specSource, runId, owner, backendCredentialId, onQueued, onAssigned, onProgress } = {}) {
    ensureConfigured();
    let previousBuildId = null;
    let snapshotReliable = true;
    try {
      previousBuildId = await getLastBuildId();
    } catch (error) {
      if (errorStatus(error) === 404) previousBuildId = 0;
      else snapshotReliable = false;
    }
    const backend = backendCredentialId !== undefined;
    let triggered;
    let uncertain = false;
    try {
      triggered = await triggerBuild({ name, specSource, runId, owner, backendCredentialId });
    } catch (error) {
      if (error.code !== 'JENKINS_TRIGGER_UNCERTAIN' && !(error instanceof JenkinsQueueError && error.code === 'JENKINS_QUEUE_ERROR')) throw error;
      uncertain = true;
    }
    try {
      let assignment;
      if (uncertain || (runId && !triggered.queueUrl)) {
        assignment = await recoverBuild(runId, uncertain ? Math.min(queueAttempts, 10) : queueAttempts);
      } else if (triggered.queueUrl) {
        assignment = await waitForQueueBuild(triggered.queueUrl, { onQueued });
      } else {
        if (!snapshotReliable) {
          throw new JenkinsQueueError(
            'Jenkins omitted the queue Location and a safe pre-trigger build snapshot was unavailable',
            'JENKINS_CORRELATION_UNAVAILABLE',
          );
        }
        const specBase64 = specSource ? Buffer.from(String(specSource), 'utf8').toString('base64') : undefined;
        const buildId = await waitForNewBuild(previousBuildId, {
          name: validateScenarioName(name),
          specBase64,
          runId,
        });
        assignment = {
          buildId,
          buildUrl: exactBuildUrl(buildId),
          queueUrl: null,
          correlation: 'lastBuild-fallback',
        };
      }
      await onAssigned?.({
        buildId: assignment.buildId,
        buildUrl: assignment.buildUrl,
        queueUrl: assignment.queueUrl,
        correlation: assignment.correlation,
      });
      const completion = backend
        ? await waitForBackendBuild(assignment.buildId, assignment.buildUrl, onProgress)
        : await waitForJenkinsSuccess(assignment.buildId, { buildUrl: assignment.buildUrl, onProgress });
      let artifacts;
      try {
        artifacts = await downloadArtifacts(assignment.buildId, { buildUrl: assignment.buildUrl });
      } catch (error) {
        artifacts = emptyArtifactResult(assignment.buildId, assignment.buildUrl, error);
      }
      return {
        ...completion,
        buildId: assignment.buildId,
        buildUrl: assignment.buildUrl,
        queueUrl: assignment.queueUrl,
        correlation: assignment.correlation,
        artifacts,
      };
    } catch (error) {
      // A 2xx/3xx trigger response confirms Jenkins accepted the build. Mark
      // later failures so auto mode never launches a duplicate local run.
      const failure = error instanceof Error ? error : new JenkinsQueueError(String(error));
      failure.jenkinsTriggered = true;
      failure.queueUrl = triggered?.queueUrl || null;
      failure.statusCode ||= 502;
      throw failure;
    }
  }

  return {
    configured,
    buildUrl,
    lastBuildUrl,
    getLastBuildInfo,
    getLastBuildId,
    triggerBuild,
    waitForQueueBuild,
    waitForNewBuild,
    waitForJenkinsSuccess,
    listArtifacts,
    downloadArtifacts,
    run,
  };
}

export default createJenkinsService;
