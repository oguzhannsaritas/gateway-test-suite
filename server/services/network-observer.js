import { redactSensitiveData } from '../utils/redaction.js';

const DEFAULT_CAPTURE_LIMIT = 50_000;

const delay = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

function safeCall(target, method, fallback = undefined) {
  try {
    return typeof target?.[method] === 'function' ? target[method]() : fallback;
  } catch {
    return fallback;
  }
}

function normalizeObservedUrl(value) {
  try {
    const url = new URL(String(value));
    url.hash = '';
    return url;
  } catch {
    return null;
  }
}

export function observedUrlsMatch(expectedValue, actualValue) {
  const expected = normalizeObservedUrl(expectedValue);
  const actual = normalizeObservedUrl(actualValue);
  if (!expected || !actual) return String(expectedValue) === String(actualValue);
  if (expected.origin !== actual.origin || expected.pathname !== actual.pathname) return false;
  // Supplying query parameters opts into an exact query match. An endpoint URL
  // without a query intentionally also matches cache-busters and correlation IDs.
  return expected.search ? expected.search === actual.search : true;
}

function limitedText(value, limit = DEFAULT_CAPTURE_LIMIT) {
  const text = String(value ?? '');
  if (text.length <= limit) return { text, truncated: false };
  return { text: text.slice(0, limit), truncated: true };
}

function parseCapturedBody(value, limit) {
  if (value === null || value === undefined) return { data: null, truncated: false };
  const bounded = limitedText(value, limit);
  try {
    return { data: JSON.parse(bounded.text), truncated: bounded.truncated };
  } catch {
    return { data: bounded.text, truncated: bounded.truncated };
  }
}

async function responseHeader(response, name) {
  try {
    if (typeof response.headerValue === 'function') return await response.headerValue(name);
    const headers = typeof response.headers === 'function' ? await response.headers() : {};
    const expectedName = String(name).toLowerCase();
    const match = Object.entries(headers || {}).find(([headerName]) => headerName.toLowerCase() === expectedName);
    return match?.[1] ?? null;
  } catch {
    return null;
  }
}

function isTextualContentType(value) {
  if (!value) return true;
  const mimeType = String(value).split(';', 1)[0].trim().toLowerCase();
  return mimeType.startsWith('text/')
    || mimeType.endsWith('+json')
    || mimeType.endsWith('+xml')
    || new Set([
      'application/json',
      'application/xml',
      'application/javascript',
      'application/x-javascript',
      'application/graphql',
      'application/x-www-form-urlencoded',
    ]).has(mimeType);
}

function parseContentLength(value) {
  if (value === null || value === undefined || value === '') return null;
  const length = Number(value);
  return Number.isSafeInteger(length) && length >= 0 ? length : null;
}

/**
 * Keep a bounded journal of traffic already emitted by a Playwright Page. The
 * journal is passive: it does not call fetch, route, continue or mutate traffic.
 */
export function createNetworkJournal(page, { maxEntries = 500, captureLimit = DEFAULT_CAPTURE_LIMIT } = {}) {
  const entries = [];
  const byRequest = new WeakMap();
  const consumedEntries = new WeakSet();

  function appendRequest(request) {
    if (!request || (typeof request !== 'object' && typeof request !== 'function')) return null;
    const existing = byRequest.get(request);
    if (existing) return existing;
    const entry = {
      request,
      response: null,
      method: String(safeCall(request, 'method', 'GET') || 'GET').toUpperCase(),
      url: String(safeCall(request, 'url', '') || ''),
      requestedAt: Date.now(),
      respondedAt: null,
    };
    byRequest.set(request, entry);
    entries.push(entry);
    if (entries.length > maxEntries) entries.splice(0, entries.length - maxEntries);
    return entry;
  }

  function attachResponse(response) {
    const request = safeCall(response, 'request');
    const entry = appendRequest(request);
    if (!entry) return;
    entry.response = response;
    entry.respondedAt = Date.now();
  }

  page.on?.('request', appendRequest);
  page.on?.('response', attachResponse);

  function find(observation, earliestTimestamp) {
    const needsResponse = observation.capture === 'response';
    for (let index = entries.length - 1; index >= 0; index -= 1) {
      const entry = entries[index];
      if (entry.requestedAt < earliestTimestamp) break;
      if (consumedEntries.has(entry)) continue;
      if (entry.method !== observation.method) continue;
      if (!observedUrlsMatch(observation.url, entry.url)) continue;
      if (needsResponse && !entry.response) continue;
      return entry;
    }
    return null;
  }

  async function waitForMatch(observation) {
    const waitStartedAt = Date.now();
    const earliestTimestamp = waitStartedAt - observation.lookbackMs;
    const timeoutAt = waitStartedAt + observation.timeoutMs;
    do {
      const entry = find(observation, earliestTimestamp);
      if (entry) {
        // Claim the exchange synchronously before returning it so concurrent or
        // repeated observations can never reuse the same browser request.
        consumedEntries.add(entry);
        return entry;
      }
      await delay(Math.min(25, Math.max(1, timeoutAt - Date.now())));
    } while (Date.now() < timeoutAt);
    const endpoint = `${observation.method} ${observation.url}`;
    throw new Error(`No browser network request matched ${endpoint} within ${observation.timeoutMs}ms`);
  }

  async function capture(observation) {
    const entry = await waitForMatch(observation);
    if (observation.capture === 'payload') {
      const body = parseCapturedBody(safeCall(entry.request, 'postData', null), captureLimit);
      return {
        kind: 'api-observation',
        capture: 'payload',
        method: entry.method,
        url: entry.url,
        data: redactSensitiveData(body.data),
        truncated: body.truncated,
        observedAt: new Date(entry.requestedAt).toISOString(),
      };
    }

    const contentType = await responseHeader(entry.response, 'content-type');
    const contentLength = parseContentLength(await responseHeader(entry.response, 'content-length'));
    if (contentLength !== null && contentLength > captureLimit) {
      throw new Error(`Browser response body exceeds the ${captureLimit} byte capture limit`);
    }
    if (!isTextualContentType(contentType)) {
      throw new Error(`Browser response body is not text-readable (${contentType})`);
    }

    const text = typeof entry.response?.text === 'function' ? await entry.response.text() : '';
    const body = parseCapturedBody(text, captureLimit);
    return {
      kind: 'api-observation',
      capture: 'response',
      method: entry.method,
      url: entry.url,
      status: Number(safeCall(entry.response, 'status', 0)) || 0,
      statusText: String(safeCall(entry.response, 'statusText', '') || ''),
      contentType,
      data: redactSensitiveData(body.data),
      truncated: body.truncated,
      observedAt: new Date(entry.respondedAt || entry.requestedAt).toISOString(),
    };
  }

  return { capture, entries };
}

export default createNetworkJournal;
