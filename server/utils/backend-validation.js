import { randomUUID } from 'node:crypto';
import { scriptLanguage } from '../../shared/script-languages.js';
import { ValidationError } from './validation.js';

/**
 * Contract of a backend (HTTP API) test suite. A suite is an ordered chain of
 * requests; each request may assert on its response and extract values that
 * later requests reference as {{variables}}.
 */

export const HTTP_METHODS = Object.freeze(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']);
export const BODY_TYPES = Object.freeze(['none', 'json', 'text', 'form']);
export const ASSERTION_TARGETS = Object.freeze(['status', 'time', 'header', 'json', 'body']);
export const EXTRACT_SOURCES = Object.freeze(['json', 'header', 'status']);

/** Operators that need no expected value. */
export const UNARY_OPERATORS = Object.freeze(['exists', 'notExists', 'isNull', 'notNull', 'empty', 'notEmpty', 'sortedDesc', 'sortedAsc']);
export const ASSERTION_OPERATORS = Object.freeze([
  'equals', 'notEquals', 'contains', 'notContains', 'matches', 'type', 'oneOf',
  'gt', 'gte', 'lt', 'lte', 'lengthEquals', 'lengthGte', 'lengthLte',
  ...UNARY_OPERATORS,
]);

export const VARIABLE_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/u;
export const DEFAULT_HTTP_STATUS_ASSERTION = Object.freeze({
  id: 'default-http-status', target: 'status', path: '', op: 'matches', value: '^2\\d\\d$',
  label: 'Varsayılan HTTP durumu 2xx olmalı',
});
const MAX_REQUESTS = 100;
const MAX_ROWS = 60;
const MAX_BODY_CHARS = 200_000;

const text = (value, max) => String(value ?? '').slice(0, max);
const idOf = (value) => (value !== undefined && value !== null && String(value).trim() ? String(value).slice(0, 80) : randomUUID());

function rows(input, label) {
  if (input === undefined || input === null) return [];
  // Accept a plain object ({ Accept: "…" }) as a convenience for imports.
  const list = Array.isArray(input)
    ? input
    : Object.entries(input).map(([key, value]) => ({ key, value }));
  if (list.length > MAX_ROWS) throw new ValidationError(`${label}: en fazla ${MAX_ROWS} satır eklenebilir.`);
  return list
    .map((row) => ({ key: text(row?.key, 200).trim(), value: text(row?.value, 4_000), enabled: row?.enabled !== false }))
    .filter((row) => row.key);
}

export function validateVariableName(input, label = 'Değişken adı') {
  const name = String(input ?? '').trim();
  if (!VARIABLE_NAME.test(name)) {
    throw new ValidationError(`${label} harf ya da alt çizgiyle başlamalı; yalnızca harf, rakam ve alt çizgi içerebilir (${name || 'boş'}).`);
  }
  return name;
}

function validateAssertion(input, where) {
  const target = String(input?.target || 'status');
  if (!ASSERTION_TARGETS.includes(target)) throw new ValidationError(`${where}: bilinmeyen doğrulama hedefi "${target}".`);
  const op = String(input?.op || 'equals');
  if (!ASSERTION_OPERATORS.includes(op)) throw new ValidationError(`${where}: bilinmeyen operatör "${op}".`);
  const path = text(input?.path, 500).trim();
  if (target === 'header' && !path) throw new ValidationError(`${where}: başlık adı gerekli.`);
  const value = text(input?.value, 4_000);
  if (!UNARY_OPERATORS.includes(op) && value === '') throw new ValidationError(`${where}: beklenen değer gerekli.`);
  // A pattern built from {{variables}} can only be checked once they are resolved.
  if (op === 'matches' && !value.includes('{{')) {
    try { new RegExp(value, 'u'); } catch { throw new ValidationError(`${where}: düzenli ifade geçersiz.`); }
  }
  return {
    id: idOf(input?.id),
    target,
    path: ['json', 'header'].includes(target) ? path : '',
    op,
    value: UNARY_OPERATORS.includes(op) ? '' : value,
    ...(input?.label ? { label: text(input.label, 200) } : {}),
  };
}

function validateExtract(input, where) {
  const source = String(input?.source || 'json');
  if (!EXTRACT_SOURCES.includes(source)) throw new ValidationError(`${where}: bilinmeyen kaynak "${source}".`);
  const path = text(input?.path, 500).trim();
  if (source === 'header' && !path) throw new ValidationError(`${where}: başlık adı gerekli.`);
  return {
    id: idOf(input?.id),
    name: validateVariableName(input?.name, `${where} değişken adı`),
    source,
    path: source === 'status' ? '' : path,
    secret: Boolean(input?.secret),
  };
}

function boundedInteger(value, fallback, min, max) {
  const number = value === undefined || value === null || value === '' ? fallback : Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.round(Math.min(max, Math.max(min, number)));
}

export function validateBackendRequest(input, index = 0) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ValidationError(`İstek ${index + 1} bir nesne olmalı.`);
  }
  const where = `İstek ${index + 1}`;
  const method = String(input.method || 'GET').toUpperCase();
  if (!HTTP_METHODS.includes(method)) throw new ValidationError(`${where}: desteklenmeyen HTTP metodu ${method}.`);
  const url = text(input.url, 4_000).trim();
  if (!url) throw new ValidationError(`${where}: URL gerekli.`);
  if (/[\u0000-\u001F\u007F]/u.test(url)) throw new ValidationError(`${where}: URL geçersiz karakter içeriyor.`);
  const bodyType = BODY_TYPES.includes(input.bodyType) ? input.bodyType : (input.body ? 'json' : 'none');
  const body = typeof input.body === 'string' ? input.body : (input.body === undefined || input.body === null ? '' : JSON.stringify(input.body, null, 2));
  if (body.length > MAX_BODY_CHARS) throw new ValidationError(`${where}: gövde çok büyük.`);
  const assertions = Array.isArray(input.assertions) ? input.assertions : [];
  const extract = Array.isArray(input.extract) ? input.extract : [];
  if (assertions.length > MAX_ROWS || extract.length > MAX_ROWS) throw new ValidationError(`${where}: en fazla ${MAX_ROWS} doğrulama ve ${MAX_ROWS} değişken tanımlanabilir.`);
  const retryAttempts = boundedInteger(input.retry?.attempts, 1, 1, 20);
  return {
    id: idOf(input.id),
    name: text(input.name, 160).trim() || `${method} ${url}`.slice(0, 160),
    method,
    url,
    headers: rows(input.headers, `${where} başlıkları`),
    query: rows(input.query, `${where} sorgu parametreleri`),
    bodyType,
    body: bodyType === 'none' ? '' : body,
    timeoutMs: boundedInteger(input.timeoutMs, 30_000, 100, 300_000),
    assertions: (assertions.length ? assertions : [DEFAULT_HTTP_STATUS_ASSERTION]).map((assertion, position) => validateAssertion(assertion, `${where} doğrulama ${position + 1}`)),
    extract: extract.map((item, position) => validateExtract(item, `${where} değişken ${position + 1}`)),
    // A failed critical request skips the rest of the chain (e.g. a failed login).
    critical: input.critical === undefined ? extract.length > 0 : Boolean(input.critical),
    retry: { attempts: retryAttempts, allowUnsafe: input.retry?.allowUnsafe === true, delayMs: boundedInteger(input.retry?.delayMs, 1_000, 0, 60_000) },
    ...(input.note ? { note: text(input.note, 1_000) } : {}),
  };
}

function validateVariables(input) {
  const list = rows(input, 'Değişkenler');
  const seen = new Set();
  return list.map((row) => {
    const key = validateVariableName(row.key);
    if (seen.has(key)) throw new ValidationError(`"${key}" değişkeni birden fazla kez tanımlanmış.`);
    seen.add(key);
    return { key, value: row.value };
  });
}

export const BACKEND_MODES = Object.freeze(['script', 'requests']);
const MAX_SCRIPT_CHARS = 200_000;

function validateScript(input) {
  const script = typeof input === 'string' ? input : '';
  if (!script.trim()) throw new ValidationError('Script boş. En az bir test yaz.');
  if (script.length > MAX_SCRIPT_CHARS) throw new ValidationError('Script çok büyük (en fazla 200.000 karakter).');
  return script;
}

export function validateBackendConfig(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new ValidationError('backendConfig gerekli.');
  const mode = BACKEND_MODES.includes(input.mode) ? input.mode : (typeof input.script === 'string' && !Array.isArray(input.requests) ? 'script' : 'requests');
  if (mode === 'script') {
    const language = input.language ?? 'javascript';
    if (!scriptLanguage(language)) throw new ValidationError('Desteklenmeyen script dili.');
    return {
      mode,
      description: text(input.description, 2_000),
      environment: input.environment ? text(input.environment, 80) : null,
      variables: validateVariables(input.variables),
      headers: [],
      requests: [],
      script: validateScript(input.script),
      language,
      timeoutSec: boundedInteger(input.timeoutSec, 120, 5, 900),
    };
  }
  const requests = input.requests;
  if (!Array.isArray(requests) || requests.length === 0) throw new ValidationError('En az bir istek eklemelisin.');
  if (requests.length > MAX_REQUESTS) throw new ValidationError(`Bir test en fazla ${MAX_REQUESTS} istek içerebilir.`);
  const validated = requests.map(validateBackendRequest);
  const ids = new Set();
  for (const request of validated) {
    if (ids.has(request.id)) request.id = randomUUID();
    ids.add(request.id);
  }
  return {
    mode,
    description: text(input.description, 2_000),
    environment: input.environment ? text(input.environment, 80) : null,
    variables: validateVariables(input.variables),
    headers: rows(input.headers, 'Ortak başlıklar'),
    requests: validated,
  };
}
