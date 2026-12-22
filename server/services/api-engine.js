import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import vm from 'node:vm';
import { REDACTED_VALUE, isSensitiveFieldName, redactSensitiveData } from '../utils/redaction.js';
import { DEFAULT_HTTP_STATUS_ASSERTION, UNARY_OPERATORS } from '../utils/backend-validation.js';

/**
 * HTTP engine of the backend test area: variable interpolation, JSON paths,
 * assertions and value extraction. Everything here is pure except `runRequest`,
 * which performs the request through the injected fetch.
 */

const STORED_BODY_LIMIT = 24_000;
const READ_BODY_LIMIT = 2_000_000;
const TOKEN = /\{\{\s*([^{}]+?)\s*\}\}/gu;
const REGEX_PATTERN_LIMIT = 1_000;
const REGEX_TIMEOUT_MS = 250;

// "matches" assertions run user-written patterns on the shared server thread.
// A catastrophic pattern such as (a+)+$ would freeze every user's requests, so
// patterns are evaluated in a vm context whose timeout interrupts the regex.
const regexSandbox = vm.createContext({ pattern: '', subject: '' });
const regexScript = new vm.Script('new RegExp(pattern, "u").test(subject)');

export function regexMatches(pattern, subject) {
  const source = String(pattern);
  if (source.length > REGEX_PATTERN_LIMIT) throw new Error(`Desen en fazla ${REGEX_PATTERN_LIMIT} karakter olabilir.`);
  regexSandbox.pattern = source;
  regexSandbox.subject = String(subject);
  try {
    return regexScript.runInContext(regexSandbox, { timeout: REGEX_TIMEOUT_MS }) === true;
  } catch (error) {
    if (error?.code === 'ERR_SCRIPT_EXECUTION_TIMEOUT') {
      throw new Error(`/${source}/ deseni ${REGEX_TIMEOUT_MS} ms içinde değerlendirilemedi; deseni sadeleştir.`);
    }
    throw new Error(`Desen geçersiz: ${error?.message || error}`);
  } finally {
    regexSandbox.subject = '';
  }
}

const pad = (value) => String(value).padStart(2, '0');
const dayString = (date) => `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;

/** Built-in values: {{$uuid}}, {{$timestamp}}, {{$isoNow}}, {{$today}}, {{$today-7}}, {{$randomInt}}. */
function dynamicValue(name, now = new Date()) {
  if (name === '$uuid') return randomUUID();
  if (name === '$timestamp') return String(now.getTime());
  if (name === '$unix') return String(Math.floor(now.getTime() / 1_000));
  if (name === '$isoNow') return now.toISOString();
  if (name === '$randomInt') return String(Math.floor(Math.random() * 1_000_000));
  const day = name.match(/^\$today(?:\s*([+-])\s*(\d{1,4}))?$/u);
  if (day) {
    const shifted = new Date(now);
    if (day[1]) shifted.setUTCDate(shifted.getUTCDate() + (day[1] === '-' ? -1 : 1) * Number(day[2]));
    return dayString(shifted);
  }
  const iso = name.match(/^\$isoNow\s*([+-])\s*(\d{1,6})\s*([smhd])$/u);
  if (iso) {
    const unit = { s: 1_000, m: 60_000, h: 3_600_000, d: 86_400_000 }[iso[3]];
    return new Date(now.getTime() + (iso[1] === '-' ? -1 : 1) * Number(iso[2]) * unit).toISOString();
  }
  return undefined;
}

export class UndefinedVariableError extends Error {
  constructor(name) {
    super(`Tanımsız değişken: {{${name}}}. Ortamda, testin değişkenlerinde ya da önceki bir isteğin çıkardığı değerlerde bulunamadı.`);
    this.name = 'UndefinedVariableError';
    this.variable = name;
  }
}

/**
 * Variables of one run. Values marked secret (and the tokens extracted during
 * the run) are replaced in everything that is logged or stored.
 */
export function createRunContext({ variables = [], now } = {}) {
  const values = new Map();
  const secrets = new Set();

  function set(name, value, { secret = false } = {}) {
    const stringValue = value === undefined || value === null ? '' : (typeof value === 'object' ? JSON.stringify(value) : String(value));
    values.set(name, stringValue);
    // Very short values would mask unrelated text ("1", "tr"), so they stay visible.
    if (secret && stringValue.length >= 6) secrets.add(stringValue);
  }
  for (const variable of variables) set(variable.key, variable.value, { secret: variable.secret });

  function interpolate(input) {
    return String(input ?? '').replace(TOKEN, (_match, rawName) => {
      const name = rawName.trim();
      if (name.startsWith('$')) {
        const dynamic = dynamicValue(name, now?.() || new Date());
        if (dynamic === undefined) throw new UndefinedVariableError(name);
        return dynamic;
      }
      if (!values.has(name)) throw new UndefinedVariableError(name);
      return values.get(name);
    });
  }

  function mask(input) {
    let output = String(input ?? '');
    // Longest first so a secret that contains another is replaced whole.
    for (const secret of [...secrets].sort((a, b) => b.length - a.length)) {
      output = output.split(secret).join(REDACTED_VALUE);
    }
    return output;
  }

  return { set, has: (name) => values.has(name), get: (name) => values.get(name), interpolate, mask };
}

// ── JSON path ────────────────────────────────────────────────────────────

const PATH_TOKEN = /\[\s*(\*|-?\d+|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')\s*\]|[^.[\]]+/gu;

/** Parse `data.items[0].name`, `data.items[*].sent` or `data["odd key"]`. */
export function parsePath(input) {
  const source = String(input ?? '').trim().replace(/^\$\.?/u, '');
  if (!source) return [];
  const tokens = [];
  let consumed = 0;
  for (const match of source.matchAll(PATH_TOKEN)) {
    const gap = source.slice(consumed, match.index);
    if (gap.replace(/\./gu, '')) throw new Error(`JSON yolu okunamadı: ${input}`);
    consumed = match.index + match[0].length;
    const bracket = match[1];
    if (bracket === undefined) tokens.push({ key: match[0] });
    else if (bracket === '*') tokens.push({ wildcard: true });
    else if (/^-?\d+$/u.test(bracket)) tokens.push({ index: Number(bracket) });
    else tokens.push({ key: bracket.slice(1, -1).replace(/\\(.)/gu, '$1') });
  }
  if (source.slice(consumed).replace(/\./gu, '')) throw new Error(`JSON yolu okunamadı: ${input}`);
  return tokens;
}

/**
 * Resolve a path. Without a wildcard there is exactly one match; with `[*]`
 * there is one match per element, each knowing whether its leaf was present.
 */
export function evaluatePath(root, input) {
  const tokens = parsePath(input);
  let matches = [{ found: true, value: root }];
  let wildcard = false;
  for (const token of tokens) {
    const next = [];
    for (const match of matches) {
      if (!match.found) { next.push(match); continue; }
      const current = match.value;
      if (token.wildcard) {
        wildcard = true;
        if (Array.isArray(current)) for (const item of current) next.push({ found: true, value: item });
        else if (current && typeof current === 'object') for (const item of Object.values(current)) next.push({ found: true, value: item });
        else next.push({ found: false, value: undefined });
      } else if (token.index !== undefined) {
        const list = Array.isArray(current) ? current : null;
        const position = list && token.index < 0 ? list.length + token.index : token.index;
        next.push(list && position >= 0 && position < list.length ? { found: true, value: list[position] } : { found: false, value: undefined });
      } else if (current && typeof current === 'object' && !Array.isArray(current) && Object.hasOwn(current, token.key)) {
        next.push({ found: true, value: current[token.key] });
      } else {
        next.push({ found: false, value: undefined });
      }
    }
    matches = next;
  }
  return { wildcard, matches };
}

// ── Assertions ───────────────────────────────────────────────────────────

const typeOf = (value) => (value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value);

function parseExpected(raw) {
  const trimmed = String(raw ?? '').trim();
  if (trimmed === '') return '';
  try { return JSON.parse(trimmed); } catch { return String(raw); }
}

function looselyEqual(actual, expected) {
  if (isDeepStrictEqual(actual, expected)) return true;
  const primitive = (value) => value === null || ['string', 'number', 'boolean'].includes(typeof value);
  return primitive(actual) && primitive(expected) && String(actual) === String(expected);
}

function preview(value, limit = 160) {
  if (value === undefined) return '(yok)';
  const textValue = typeof value === 'string' ? value : JSON.stringify(value);
  return textValue.length > limit ? `${textValue.slice(0, limit)}…` : textValue;
}

function sizeOf(value) {
  if (typeof value === 'string' || Array.isArray(value)) return value.length;
  if (value && typeof value === 'object') return Object.keys(value).length;
  return null;
}

function isSorted(values, direction) {
  for (let index = 1; index < values.length; index += 1) {
    const previous = values[index - 1];
    const current = values[index];
    const comparable = typeof previous === typeof current && ['number', 'string'].includes(typeof current);
    if (!comparable) return false;
    if (direction === 'desc' ? previous < current : previous > current) return false;
  }
  return true;
}

/** Check one value; returns null when it passes, otherwise the reason. */
function checkValue(op, actual, expectedRaw) {
  const expected = parseExpected(expectedRaw);
  switch (op) {
    case 'equals': return looselyEqual(actual, expected) ? null : `beklenen ${preview(expected)}, gelen ${preview(actual)}`;
    case 'notEquals': return looselyEqual(actual, expected) ? `${preview(expected)} olmamalıydı` : null;
    case 'isNull': return actual === null ? null : `null bekleniyordu, gelen ${preview(actual)}`;
    case 'notNull': return actual === null || actual === undefined ? 'null olmamalıydı' : null;
    case 'type': {
      const wanted = String(expectedRaw).trim().toLowerCase().split(/\s*[|,]\s*/u);
      return wanted.includes(typeOf(actual)) ? null : `tip ${wanted.join(' | ')} bekleniyordu, gelen ${typeOf(actual)}`;
    }
    case 'contains': {
      if (Array.isArray(actual)) return actual.some((item) => looselyEqual(item, expected)) ? null : `dizi ${preview(expected)} içermiyor`;
      return String(typeof actual === 'string' ? actual : JSON.stringify(actual)).includes(String(expectedRaw)) ? null : `${preview(String(expectedRaw))} içermiyor (gelen ${preview(actual)})`;
    }
    case 'notContains': {
      if (Array.isArray(actual)) return actual.some((item) => looselyEqual(item, expected)) ? `dizi ${preview(expected)} içermemeliydi` : null;
      return String(typeof actual === 'string' ? actual : JSON.stringify(actual)).includes(String(expectedRaw)) ? `${preview(String(expectedRaw))} içermemeliydi` : null;
    }
    case 'matches':
      return regexMatches(expectedRaw, typeof actual === 'string' ? actual : JSON.stringify(actual)) ? null : `/${expectedRaw}/ ile eşleşmiyor (gelen ${preview(actual)})`;
    case 'oneOf': {
      const options = Array.isArray(expected) ? expected : String(expectedRaw).split(',').map((item) => parseExpected(item));
      return options.some((option) => looselyEqual(actual, option)) ? null : `${preview(options)} değerlerinden biri bekleniyordu, gelen ${preview(actual)}`;
    }
    case 'gt': case 'gte': case 'lt': case 'lte': {
      const left = Number(actual);
      const right = Number(expected);
      if (actual === null || actual === '' || !Number.isFinite(left) || !Number.isFinite(right)) return `sayısal karşılaştırma yapılamadı (gelen ${preview(actual)})`;
      const ok = { gt: left > right, gte: left >= right, lt: left < right, lte: left <= right }[op];
      const sign = { gt: '>', gte: '≥', lt: '<', lte: '≤' }[op];
      return ok ? null : `${sign} ${right} bekleniyordu, gelen ${left}`;
    }
    default: return `desteklenmeyen operatör: ${op}`;
  }
}

/** Operators that look at a collection (or a wildcard result) as a whole. */
function checkCollection(op, collection, expectedRaw) {
  const size = sizeOf(collection);
  if (['sortedDesc', 'sortedAsc'].includes(op)) {
    if (!Array.isArray(collection)) return `sıralama için dizi bekleniyordu, gelen ${typeOf(collection)}`;
    return isSorted(collection, op === 'sortedDesc' ? 'desc' : 'asc') ? null : `${op === 'sortedDesc' ? 'azalan' : 'artan'} sırada değil: ${preview(collection)}`;
  }
  if (size === null) return `uzunluğu ölçülemeyen değer: ${preview(collection)}`;
  const expected = Number(parseExpected(expectedRaw));
  if (op === 'empty') return size === 0 ? null : `boş bekleniyordu, ${size} öğe var`;
  if (op === 'notEmpty') return size > 0 ? null : 'boş olmamalıydı';
  if (!Number.isFinite(expected)) return 'beklenen uzunluk sayı olmalı';
  if (op === 'lengthEquals') return size === expected ? null : `uzunluk ${expected} bekleniyordu, gelen ${size}`;
  if (op === 'lengthGte') return size >= expected ? null : `uzunluk ≥ ${expected} bekleniyordu, gelen ${size}`;
  if (op === 'lengthLte') return size <= expected ? null : `uzunluk ≤ ${expected} bekleniyordu, gelen ${size}`;
  return `desteklenmeyen operatör: ${op}`;
}

const COLLECTION_OPERATORS = new Set(['empty', 'notEmpty', 'lengthEquals', 'lengthGte', 'lengthLte', 'sortedDesc', 'sortedAsc']);

const OPERATOR_TEXT = {
  equals: '=', notEquals: '≠', contains: 'içerir', notContains: 'içermez', matches: 'eşleşir', type: 'tipi', oneOf: 'şunlardan biri',
  gt: '>', gte: '≥', lt: '<', lte: '≤', lengthEquals: 'uzunluk =', lengthGte: 'uzunluk ≥', lengthLte: 'uzunluk ≤',
  exists: 'var', notExists: 'yok', isNull: 'null', notNull: 'null değil', empty: 'boş', notEmpty: 'boş değil', sortedDesc: 'azalan sıralı', sortedAsc: 'artan sıralı',
};

export function describeAssertion(assertion, expected = assertion.value) {
  const subject = {
    status: 'HTTP durumu',
    time: 'Yanıt süresi (ms)',
    body: 'Gövde',
    header: `Başlık ${assertion.path}`,
    json: assertion.path ? `$.${assertion.path.replace(/^\$\.?/u, '')}` : '$ (tüm yanıt)',
  }[assertion.target];
  const tail = UNARY_OPERATORS.includes(assertion.op) ? '' : ` ${expected}`;
  return `${subject} ${OPERATOR_TEXT[assertion.op] || assertion.op}${tail}`;
}

/**
 * Evaluate one assertion against a response. `expected` is the already
 * interpolated expected value.
 */
export function evaluateAssertion(assertion, response, expected = assertion.value) {
  const outcome = (failure, actual) => ({
    id: assertion.id,
    label: assertion.label || describeAssertion(assertion, expected),
    passed: !failure,
    ...(actual !== undefined ? { actual: preview(actual, 300) } : {}),
    ...(failure ? { message: failure } : {}),
  });
  const { target, op } = assertion;

  try {
    if (target === 'json') {
      if (response.json === undefined) return outcome('yanıt JSON değil');
      const { wildcard, matches } = evaluatePath(response.json, assertion.path);
      if (op === 'exists') {
        const missing = matches.filter((match) => !match.found).length;
        return outcome(missing ? (wildcard ? `${matches.length} öğenin ${missing} tanesinde alan yok` : 'alan yanıtta yok') : null);
      }
      if (op === 'notExists') {
        const present = matches.filter((match) => match.found).length;
        return outcome(present ? (wildcard ? `${present} öğede alan var, olmamalıydı` : 'alan yanıtta var, olmamalıydı') : null, wildcard ? undefined : matches[0]?.value);
      }
      const found = matches.filter((match) => match.found).map((match) => match.value);
      if (wildcard) {
        // Ordering looks at the matched values as one series; every other check applies to each of them.
        if (['sortedDesc', 'sortedAsc'].includes(op)) return outcome(checkCollection(op, found, expected), found);
        const missing = matches.length - found.length;
        if (missing) return outcome(`${matches.length} öğenin ${missing} tanesinde alan yok`);
        for (const [index, value] of found.entries()) {
          const failure = COLLECTION_OPERATORS.has(op) ? checkCollection(op, value, expected) : checkValue(op, value, expected);
          if (failure) return outcome(`[${index}] ${failure}`, value);
        }
        return outcome(null, found);
      }
      if (!matches[0]?.found) return outcome('alan yanıtta yok');
      const value = matches[0].value;
      return outcome(COLLECTION_OPERATORS.has(op) ? checkCollection(op, value, expected) : checkValue(op, value, expected), value);
    }

    let actual;
    if (target === 'status') actual = response.status;
    else if (target === 'time') actual = Math.round(response.durationMs);
    else if (target === 'body') actual = response.text;
    else actual = response.headers[String(assertion.path).toLowerCase()];

    if (op === 'exists') return outcome(actual === undefined ? 'bulunamadı' : null, actual);
    if (op === 'notExists') return outcome(actual === undefined ? null : 'olmamalıydı', actual);
    if (actual === undefined) return outcome('bulunamadı');
    return outcome(COLLECTION_OPERATORS.has(op) ? checkCollection(op, actual, expected) : checkValue(op, actual, expected), target === 'body' ? undefined : actual);
  } catch (error) {
    return outcome(error instanceof Error ? error.message : String(error));
  }
}

// ── Request execution ────────────────────────────────────────────────────

const enabledRows = (list) => (list || []).filter((row) => row.enabled !== false && row.key);

/** Resolve a stored request into the concrete call, or throw on an undefined variable. */
export function buildCall(request, context, sharedHeaders = []) {
  const headers = {};
  // A shared header whose variable is not known yet (the token before login) is skipped.
  for (const row of enabledRows(sharedHeaders)) {
    try { headers[context.interpolate(row.key)] = context.interpolate(row.value); } catch (error) {
      if (!(error instanceof UndefinedVariableError)) throw error;
    }
  }
  for (const row of enabledRows(request.headers)) {
    const key = context.interpolate(row.key);
    for (const existing of Object.keys(headers)) if (existing.toLowerCase() === key.toLowerCase()) delete headers[existing];
    headers[key] = context.interpolate(row.value);
  }

  let parsed;
  const rawUrl = context.interpolate(request.url).trim();
  try { parsed = new URL(rawUrl); } catch { throw new Error(`URL geçersiz: ${context.mask(rawUrl)}. Tam bir http(s) adresi olmalı (ör. {{base_url}}/api/v1/…).`); }
  if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('Yalnızca http(s) adreslerine istek atılabilir.');
  for (const row of enabledRows(request.query)) parsed.searchParams.append(context.interpolate(row.key), context.interpolate(row.value));

  const method = request.method;
  let body;
  if (request.bodyType && request.bodyType !== 'none' && !['GET', 'HEAD'].includes(method)) {
    body = context.interpolate(request.body);
    const hasContentType = Object.keys(headers).some((key) => key.toLowerCase() === 'content-type');
    if (!hasContentType) {
      headers['Content-Type'] = { json: 'application/json', form: 'application/x-www-form-urlencoded', text: 'text/plain' }[request.bodyType];
    }
    if (request.bodyType === 'json' && body.trim()) {
      try { JSON.parse(body); } catch { throw new Error('İstek gövdesi geçerli JSON değil (değişkenler yerleştirildikten sonra).'); }
    }
  }
  return { method, url: parsed.toString(), headers, body };
}

async function readBody(response) {
  const textValue = await response.text();
  return textValue.length > READ_BODY_LIMIT ? textValue.slice(0, READ_BODY_LIMIT) : textValue;
}

function publicHeaders(headers, context) {
  const output = {};
  for (const [key, value] of Object.entries(headers)) {
    output[key] = isSensitiveFieldName(key) || /^(cookie|set-cookie|x-api-key)$/iu.test(key) ? REDACTED_VALUE : context.mask(value);
  }
  return output;
}

function publicBody(textValue, context) {
  if (!textValue) return { body: '', truncated: false };
  const redacted = context.mask(redactSensitiveData(textValue));
  return { body: redacted.slice(0, STORED_BODY_LIMIT), truncated: redacted.length > STORED_BODY_LIMIT };
}

async function attempt(request, context, { fetchFn, sharedHeaders }) {
  const call = buildCall(request, context, sharedHeaders);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), request.timeoutMs || 30_000);
  const started = performance.now();
  let raw;
  let textValue;
  try {
    raw = await fetchFn(call.url, { method: call.method, headers: call.headers, body: call.body, signal: controller.signal });
    textValue = await readBody(raw);
  } catch (error) {
    const cause = error?.cause?.code || error?.cause?.message;
    const failure = new Error(error?.name === 'AbortError'
      ? `İstek ${request.timeoutMs || 30_000} ms içinde yanıt vermedi.`
      : `İstek gönderilemedi: ${error instanceof Error ? error.message : String(error)}${cause ? ` (${cause})` : ''}`);
    failure.call = call;
    failure.durationMs = performance.now() - started;
    throw failure;
  } finally {
    clearTimeout(timer);
  }
  const durationMs = performance.now() - started;
  const headers = {};
  raw.headers?.forEach?.((value, key) => { headers[key.toLowerCase()] = value; });
  let json;
  if (textValue) { try { json = JSON.parse(textValue); } catch { json = undefined; } }
  const response = { status: raw.status, statusText: raw.statusText || '', headers, text: textValue, json, durationMs };

  const assertions = (request.assertions?.length ? request.assertions : [DEFAULT_HTTP_STATUS_ASSERTION]).map((assertion) => {
    let expected;
    try { expected = context.interpolate(assertion.value); } catch (error) {
      return { id: assertion.id, label: assertion.label || describeAssertion(assertion), passed: false, message: error.message };
    }
    const outcome = evaluateAssertion(assertion, response, expected);
    if (!outcome.passed && assertion.id === DEFAULT_HTTP_STATUS_ASSERTION.id && assertion.op === 'matches' && assertion.value === DEFAULT_HTTP_STATUS_ASSERTION.value) {
      outcome.message = `HTTP 2xx bekleniyordu; gelen HTTP ${response.status}.`;
    }
    return { ...outcome, label: context.mask(outcome.label), ...(outcome.actual ? { actual: context.mask(outcome.actual) } : {}), ...(outcome.message ? { message: context.mask(outcome.message) } : {}) };
  });
  return { call, response, assertions };
}

function extractValues(request, response, context) {
  const extracted = [];
  const failures = [];
  for (const item of request.extract) {
    let value;
    if (item.source === 'status') value = response.status;
    else if (item.source === 'header') value = response.headers[item.path.toLowerCase()];
    else if (response.json !== undefined) {
      const { matches, wildcard } = evaluatePath(response.json, item.path);
      const found = matches.filter((match) => match.found).map((match) => match.value);
      value = wildcard ? found : found[0];
    }
    if (value === undefined) {
      failures.push(`"${item.name}" değişkeni çıkarılamadı (${item.source}${item.path ? `: ${item.path}` : ''} yanıtta yok)`);
      continue;
    }
    const secret = item.secret || isSensitiveFieldName(item.name);
    context.set(item.name, value, { secret });
    extracted.push({ name: item.name, value: secret ? REDACTED_VALUE : preview(value, 200), secret });
  }
  return { extracted, failures };
}

/**
 * Run one request (with its retries) and describe what happened in a form
 * that is safe to store: secrets are already masked.
 */
function publicAttempt(last, context) {
  const stored = publicBody(last.response.text, context);
  return {
    request: {
      method: last.call.method, url: context.mask(last.call.url), headers: publicHeaders(last.call.headers, context),
      ...(last.call.body ? { body: publicBody(last.call.body, context).body } : {}),
    },
    response: {
      status: last.response.status, statusText: last.response.statusText,
      headers: publicHeaders(last.response.headers, context), body: stored.body, truncated: stored.truncated,
      sizeBytes: Buffer.byteLength(last.response.text || '', 'utf8'), durationMs: Math.round(last.response.durationMs),
    },
    assertions: last.assertions,
  };
}

export async function runRequest(request, context, { fetchFn, sharedHeaders = [], sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) } = {}) {
  const requestedAttempts = Math.max(1, request.retry?.attempts || 1);
  const unsafe = !['GET', 'HEAD', 'OPTIONS'].includes(String(request.method || 'GET').toUpperCase());
  const retrySuppressed = unsafe && requestedAttempts > 1 && request.retry?.allowUnsafe !== true;
  const attempts = retrySuppressed ? 1 : requestedAttempts;
  const history = [];
  let last = null;
  let error = null;
  for (let number = 1; number <= attempts; number += 1) {
    last = null; error = null;
    const startedAt = new Date().toISOString();
    const started = performance.now();
    try {
      last = await attempt(request, context, { fetchFn, sharedHeaders });
      const passed = last.assertions.every((assertion) => assertion.passed);
      history.push({ number, startedAt, durationMs: Math.round(performance.now() - started), status: passed ? 'passed' : 'failed', ...publicAttempt(last, context) });
      if (passed) break;
    } catch (caught) {
      error = caught;
      history.push({ number, startedAt, durationMs: Math.round(performance.now() - started), status: 'failed', error: context.mask(caught.message),
        ...(caught.call ? { request: { method: caught.call.method, url: context.mask(caught.call.url), headers: publicHeaders(caught.call.headers, context),
          ...(caught.call.body ? { body: publicBody(caught.call.body, context).body } : {}) } } : {}),
      });
      if (caught instanceof UndefinedVariableError || !/gönderilemedi|yanıt vermedi/u.test(caught.message)) break;
    }
    if (number < attempts) await sleep(request.retry?.delayMs ?? 1_000);
  }
  const detail = {
    attempts: history.length, attemptHistory: history, retrySuppressed,
    usedDefaultStatusCheck: !request.assertions?.length || (request.assertions.length === 1 && request.assertions[0].id === DEFAULT_HTTP_STATUS_ASSERTION.id && request.assertions[0].target === 'status' && request.assertions[0].op === 'matches' && request.assertions[0].value === DEFAULT_HTTP_STATUS_ASSERTION.value),
    ...(last ? publicAttempt(last, context) : history.at(-1)?.request ? { request: history.at(-1).request } : {}),
  };
  if (error) return { passed: false, error: context.mask(error.message), detail };
  const failed = last.assertions.filter((assertion) => !assertion.passed);
  const { extracted, failures } = failed.length ? { extracted: [], failures: [] } : extractValues(request, last.response, context);
  detail.extracted = extracted;
  const problems = [...failed.map((assertion) => `${assertion.label}: ${assertion.message}`), ...failures];
  detail.recovered = history.length > 1 && problems.length === 0;
  // Extractions may register additional secrets after earlier attempts were captured.
  const maskDetail = (value) => typeof value === 'string' ? context.mask(value)
    : Array.isArray(value) ? value.map(maskDetail)
    : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, maskDetail(item)])) : value;
  const maskedDetail = maskDetail(detail);
  return {
    passed: problems.length === 0,
    error: problems.length ? problems.slice(0, 4).join(' · ') + (problems.length > 4 ? ` · +${problems.length - 4} doğrulama daha` : '') : null,
    detail: maskedDetail,
  };
}
