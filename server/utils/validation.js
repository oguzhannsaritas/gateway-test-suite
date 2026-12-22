import path from 'node:path';
import { ACTION_TYPES, normalizeStep } from './normalize.js';
import { validateBackendConfig } from './backend-validation.js';

export class ValidationError extends Error {
  constructor(message, details = undefined) {
    super(message);
    this.name = 'ValidationError';
    this.statusCode = 400;
    this.details = details;
  }
}

const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/u;
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu;

export function canonicalScenarioName(input) {
  const value = String(input ?? '').trim();
  return value.endsWith('.spec.js') ? value.slice(0, -8) : value;
}

export function validateScenarioName(input) {
  const name = canonicalScenarioName(input);
  if (!name) throw new ValidationError('Scenario name is required');
  if (!SAFE_NAME.test(name) || name === '.' || name === '..' || WINDOWS_RESERVED.test(name)) {
    throw new ValidationError(
      'Scenario name may only contain letters, numbers, dot, underscore and hyphen (max 100 characters)',
    );
  }
  return name;
}

export function validateUrl(input, { allowAboutBlank = false } = {}) {
  const value = String(input ?? '').trim();
  if (allowAboutBlank && value === 'about:blank') return value;
  if (!value) throw new ValidationError('A URL is required');
  if (value.length > 2_048 || /[\u0000-\u001F\u007F]/u.test(value)) {
    throw new ValidationError('URL is invalid or too long');
  }
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new ValidationError('URL must be an absolute http(s) URL');
  }
  if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname) {
    throw new ValidationError('Only absolute http(s) URLs are allowed');
  }
  return parsed.toString();
}

export function validateSelector(input, { label = 'Selector', allowEmpty = false } = {}) {
  const selector = String(input ?? '').trim();
  if (!selector && allowEmpty) return selector;
  if (!selector) throw new ValidationError(`${label} is required`);
  if (selector.length > 2_000 || /[\u0000\u0008\u000B\u000C\u000E-\u001F\u007F]/u.test(selector)) {
    throw new ValidationError(`${label} is invalid or too long`);
  }
  return selector;
}

export function validateStep(input) {
  const step = normalizeStep(input);
  switch (step.testButton) {
    case ACTION_TYPES.GOTO:
      step.selectedStep = validateUrl(step.selectedStep);
      break;
    case ACTION_TYPES.CLICK:
    case ACTION_TYPES.FILL:
    case ACTION_TYPES.CHECK:
    case ACTION_TYPES.UNCHECK:
    case ACTION_TYPES.SELECT_OPTION:
    case ACTION_TYPES.TEXT:
    case ACTION_TYPES.ASSERT_VISIBLE:
    case ACTION_TYPES.ASSERT_TEXT:
      step.selectedStep = validateSelector(step.selectedStep, {
        label: step.testButton === ACTION_TYPES.TEXT ? 'Visible text' : 'Selector',
      });
      break;
    case ACTION_TYPES.WAIT_TIMEOUT: {
      const timeout = step.value === '' ? 3_000 : Number(step.value);
      if (!Number.isFinite(timeout) || timeout < 0 || timeout > 300_000) {
        throw new ValidationError('Wait timeout must be between 0 and 300000 milliseconds');
      }
      step.value = String(timeout);
      break;
    }
    case ACTION_TYPES.WAIT_LOAD: {
      const state = step.value || 'load';
      if (!['load', 'domcontentloaded', 'networkidle'].includes(state)) {
        throw new ValidationError('Load state must be load, domcontentloaded or networkidle');
      }
      step.value = state;
      break;
    }
    case ACTION_TYPES.SCROLL:
      step.selectedStep = step.selectedStep || 'down';
      break;
    case ACTION_TYPES.PRESS: {
      const key = step.value || 'Enter';
      if (!/^[A-Za-z0-9]+(?:\+[A-Za-z0-9]+){0,3}$/u.test(key) || key.length > 40) {
        throw new ValidationError('Key must be a key name such as Enter, Tab or Control+A');
      }
      step.value = key;
      step.selectedStep = validateSelector(step.selectedStep, { allowEmpty: true });
      break;
    }
    default:
      throw new ValidationError(`Unsupported action: ${step.testButton}`);
  }
  return step;
}

const TYPES = new Set(['e2e', 'api', 'speed', 'system', 'stress', 'mixed', 'backend']);
const HTTP_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']);
const API_CAPTURE_TARGETS = new Set(['payload', 'response']);

function validateApiRequest(request) {
  return {
    ...request,
    method: String(request.method || 'GET').toUpperCase(),
    url: validateUrl(request.url),
  };
}

function boundedMilliseconds(value, fallback, label, { min = 0, max = 300_000 } = {}) {
  const number = value === undefined || value === null || value === '' ? fallback : Number(value);
  if (!Number.isFinite(number) || number < min || number > max) {
    throw new ValidationError(`${label} must be between ${min} and ${max} milliseconds`);
  }
  return Math.round(number);
}

/**
 * Validate a passive browser-network observation. Unlike an API request this
 * contract never contains headers or a body to send: it only describes which
 * request Playwright should match and which side of that exchange to retain.
 */
export function validateApiObservation(input) {
  const observation = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const method = String(observation.method || 'GET').toUpperCase();
  if (!HTTP_METHODS.has(method)) throw new ValidationError(`Unsupported HTTP method: ${method}`);

  const requestedCapture = String(observation.capture || observation.dataSource || 'response').toLowerCase();
  const capture = requestedCapture === 'request' ? 'payload' : requestedCapture;
  if (!API_CAPTURE_TARGETS.has(capture)) {
    throw new ValidationError('API observation capture must be payload or response');
  }

  return {
    method,
    url: validateUrl(observation.url),
    capture,
    timeoutMs: boundedMilliseconds(observation.timeoutMs, 10_000, 'API observation timeout', { min: 1 }),
    lookbackMs: boundedMilliseconds(observation.lookbackMs, 30_000, 'API observation lookback'),
  };
}

function validateSystemCheck(check, index = 0) {
  return {
    ...check,
    name: String(check.name || `check-${index + 1}`),
    url: validateUrl(check.url),
  };
}

function validateFlowItem(item, index) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) {
    throw new ValidationError(`flow[${index}] must be an object`);
  }
  const kind = String(item.kind || '').toLowerCase();
  const base = { id: String(item.id || `flow-${index + 1}`), kind };
  if (kind === 'e2e') return { ...base, step: validateStep(item.step) };
  if (kind === 'api') return { ...base, request: validateApiRequest(item.request || {}) };
  if (kind === 'api-observe') {
    return { ...base, observation: validateApiObservation(item.observation || item.observe || {}) };
  }
  if (kind === 'system') return { ...base, check: validateSystemCheck(item.check || {}, index) };
  if (kind === 'speed') {
    return { ...base, config: { ...(item.config || {}), url: validateUrl(item.config?.url) } };
  }
  if (kind === 'stress') {
    return { ...base, config: { ...(item.config || {}), url: validateUrl(item.config?.url) } };
  }
  throw new ValidationError(`Unsupported flow item kind: ${kind || '(empty)'}`);
}

export function validateScenario(input, { requireName = true } = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ValidationError('Scenario must be an object');
  }
  const type = String(input.type || 'e2e').toLowerCase();
  if (!TYPES.has(type)) throw new ValidationError(`Unsupported test type: ${type}`);

  const scenario = { ...input, type };
  if (requireName) scenario.name = validateScenarioName(input.name);
  if (input.baseUrl) scenario.baseUrl = validateUrl(input.baseUrl);

  if (type === 'mixed') {
    if (!Array.isArray(input.flow) || input.flow.length === 0) {
      throw new ValidationError('flow must contain at least one step');
    }
    scenario.flow = input.flow.map(validateFlowItem);
    let hasPrecedingBrowserStep = false;
    scenario.flow.forEach((item, index) => {
      if (item.kind === 'api-observe' && !hasPrecedingBrowserStep) {
        throw new ValidationError(`flow[${index}] api-observe must follow an e2e item`);
      }
      if (item.kind === 'e2e') hasPrecedingBrowserStep = true;
    });
    scenario.steps = scenario.flow.filter((item) => item.kind === 'e2e').map((item) => item.step);
  } else if (type === 'e2e') {
    if (!Array.isArray(input.steps)) throw new ValidationError('steps must be an array');
    scenario.steps = input.steps.map(validateStep);
  } else if (type === 'api') {
    const requests = input.apiConfig?.requests;
    if (!Array.isArray(requests) || requests.length === 0) {
      throw new ValidationError('apiConfig.requests must contain at least one request');
    }
    scenario.apiConfig = {
      ...input.apiConfig,
      requests: requests.map(validateApiRequest),
    };
    scenario.steps = Array.isArray(input.steps) ? input.steps : [];
  } else if (type === 'backend') {
    scenario.backendConfig = validateBackendConfig(input.backendConfig);
    scenario.steps = [];
  } else if (type === 'speed') {
    scenario.speedConfig = { ...input.speedConfig, url: validateUrl(input.speedConfig?.url) };
    scenario.steps = Array.isArray(input.steps) ? input.steps : [];
  } else if (type === 'system') {
    const checks = input.systemConfig?.checks;
    if (!Array.isArray(checks) || checks.length === 0) {
      throw new ValidationError('systemConfig.checks must contain at least one check');
    }
    scenario.systemConfig = {
      ...input.systemConfig,
      checks: checks.map(validateSystemCheck),
    };
    scenario.steps = Array.isArray(input.steps) ? input.steps : [];
  } else {
    scenario.stressConfig = { ...input.stressConfig, url: validateUrl(input.stressConfig?.url) };
    scenario.steps = Array.isArray(input.steps) ? input.steps : [];
  }

  return scenario;
}

/** Resolve a user-derived filename and verify it stays within its root. */
export function resolveInside(root, ...segments) {
  const resolvedRoot = path.resolve(root);
  const resolved = path.resolve(resolvedRoot, ...segments);
  if (resolved !== resolvedRoot && !resolved.startsWith(`${resolvedRoot}${path.sep}`)) {
    throw new ValidationError('Resolved path escapes the configured data directory');
  }
  return resolved;
}
