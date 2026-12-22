/**
 * Runs one backend test script in an isolated process. The parent starts it
 * with Node's permission model (no file system, no child processes) and an
 * empty environment; the job arrives on stdin and events leave on stdout as
 * one JSON object per line.
 *
 * Script API: test, http, expect, env, log, sleep, retry, secret, crypto, files.
 */
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';

const emit = (event) => process.stdout.write(`${JSON.stringify(event)}\n`);
const AsyncFunction = (async () => {}).constructor;
/** Lines the wrapper puts before the user's first line; used to report script line numbers. */
const WRAPPER_LINES = 3;

async function readJob() {
  let raw = '';
  for await (const chunk of process.stdin) raw += chunk;
  return JSON.parse(raw);
}

function show(value, limit = 300) {
  let text;
  if (value === undefined) text = 'undefined';
  else if (typeof value === 'string') text = JSON.stringify(value);
  else if (typeof value === 'function') text = '[Function]';
  else { try { text = JSON.stringify(value); } catch { text = String(value); } }
  return text.length > limit ? `${text.slice(0, limit)}…` : text;
}

class ExpectationError extends Error {
  constructor(message) { super(message); this.name = 'ExpectationError'; }
}

/** Line of the user's script an error came from, when the stack still knows it. */
function scriptLine(error) {
  const match = String(error?.stack || '').match(/(?:<anonymous>|eval at [^)]*\)|script\.js):(\d+):\d+/u);
  if (!match) return null;
  const line = Number(match[1]) - WRAPPER_LINES;
  return line > 0 ? line : null;
}

function valueAt(target, path) {
  let current = target;
  for (const key of String(path).replace(/\[(\w+)\]/gu, '.$1').split('.').filter(Boolean)) {
    if (current === null || current === undefined || !Object.hasOwn(Object(current), key)) return { found: false };
    current = current[key];
  }
  return { found: true, value: current };
}

function createExpect() {
  const build = (actual, negated) => {
    const check = (pass, positive, negative) => {
      if (pass === negated) throw new ExpectationError(negated ? negative : positive);
    };
    const isResponse = actual && typeof actual === 'object' && 'status' in actual && 'headers' in actual;
    const size = (value) => (typeof value === 'string' || Array.isArray(value) ? value.length : value && typeof value === 'object' ? Object.keys(value).length : NaN);
    const number = (expected, compare, sign) => check(
      typeof actual === 'number' && compare(actual, expected),
      `${show(actual)} ${sign} ${show(expected)} olmalıydı`,
      `${show(actual)} ${sign} ${show(expected)} olmamalıydı`,
    );
    const matchers = {
      toBe: (expected) => check(Object.is(actual, expected), `beklenen ${show(expected)}, gelen ${show(actual)}`, `${show(expected)} olmamalıydı`),
      toEqual: (expected) => check(isDeepStrictEqual(actual, expected), `beklenen ${show(expected)}, gelen ${show(actual)}`, `${show(expected)} ile eşit olmamalıydı`),
      toBeTruthy: () => check(Boolean(actual), `doğru (truthy) bekleniyordu, gelen ${show(actual)}`, `yanlış (falsy) bekleniyordu, gelen ${show(actual)}`),
      toBeFalsy: () => check(!actual, `yanlış (falsy) bekleniyordu, gelen ${show(actual)}`, `doğru (truthy) bekleniyordu, gelen ${show(actual)}`),
      toBeDefined: () => check(actual !== undefined, 'tanımlı bir değer bekleniyordu, gelen undefined', `undefined bekleniyordu, gelen ${show(actual)}`),
      toBeUndefined: () => check(actual === undefined, `undefined bekleniyordu, gelen ${show(actual)}`, 'undefined olmamalıydı'),
      toBeNull: () => check(actual === null, `null bekleniyordu, gelen ${show(actual)}`, 'null olmamalıydı'),
      toBeType: (expected) => {
        const type = actual === null ? 'null' : Array.isArray(actual) ? 'array' : typeof actual;
        check(type === expected, `tip ${expected} bekleniyordu, gelen ${type}`, `tip ${expected} olmamalıydı`);
      },
      toBeGreaterThan: (expected) => number(expected, (a, b) => a > b, '>'),
      toBeGreaterThanOrEqual: (expected) => number(expected, (a, b) => a >= b, '≥'),
      toBeLessThan: (expected) => number(expected, (a, b) => a < b, '<'),
      toBeLessThanOrEqual: (expected) => number(expected, (a, b) => a <= b, '≤'),
      toContain: (expected) => {
        const pass = typeof actual === 'string' ? actual.includes(expected) : Array.isArray(actual) && actual.some((item) => isDeepStrictEqual(item, expected));
        check(pass, `${show(actual)} içinde ${show(expected)} yok`, `${show(expected)} içermemeliydi`);
      },
      toMatch: (pattern) => {
        const regex = pattern instanceof RegExp ? pattern : new RegExp(String(pattern), 'u');
        check(typeof actual === 'string' && regex.test(actual), `${show(actual)}, ${regex} ile eşleşmiyor`, `${regex} ile eşleşmemeliydi`);
      },
      toHaveLength: (expected) => check(size(actual) === expected, `uzunluk ${expected} bekleniyordu, gelen ${size(actual)}`, `uzunluk ${expected} olmamalıydı`),
      toBeEmpty: () => check(size(actual) === 0, `boş bekleniyordu, ${size(actual)} öğe var`, 'boş olmamalıydı'),
      toHaveProperty: (path, ...expected) => {
        const found = valueAt(actual, path);
        if (!expected.length) return check(found.found, `"${path}" alanı yok`, `"${path}" alanı olmamalıydı`);
        return check(found.found && isDeepStrictEqual(found.value, expected[0]), `"${path}" = ${show(expected[0])} bekleniyordu, gelen ${found.found ? show(found.value) : '(yok)'}`, `"${path}" = ${show(expected[0])} olmamalıydı`);
      },
      toBeOneOf: (options) => check(options.some((option) => isDeepStrictEqual(actual, option)), `${show(options)} değerlerinden biri bekleniyordu, gelen ${show(actual)}`, `${show(options)} değerlerinden biri olmamalıydı`),
      toBeSorted: (direction = 'asc') => {
        const list = Array.isArray(actual) ? actual : [];
        const sorted = Array.isArray(actual) && list.every((item, index) => index === 0 || (direction === 'desc' ? list[index - 1] >= item : list[index - 1] <= item));
        check(sorted, `${direction === 'desc' ? 'azalan' : 'artan'} sırada değil: ${show(actual)}`, 'sıralı olmamalıydı');
      },
      toSatisfy: (predicate, description = 'koşul') => check(Boolean(predicate(actual)), `${description} sağlanmadı, gelen ${show(actual)}`, `${description} sağlanmamalıydı`),
      // Response helpers: expect(res).toHaveStatus(200)
      toHaveStatus: (expected) => {
        if (!isResponse) throw new ExpectationError('toHaveStatus yalnızca http yanıtlarıyla kullanılır');
        const options = Array.isArray(expected) ? expected : [expected];
        const body = actual.text ? ` · yanıt: ${show(actual.json ?? actual.text, 240)}` : '';
        check(options.includes(actual.status), `HTTP ${options.join(' / ')} bekleniyordu, gelen ${actual.status}${body}`, `HTTP ${options.join(' / ')} olmamalıydı`);
      },
      toHaveHeader: (name, expected) => {
        if (!isResponse) throw new ExpectationError('toHaveHeader yalnızca http yanıtlarıyla kullanılır');
        const value = actual.headers[String(name).toLowerCase()];
        if (expected === undefined) return check(value !== undefined, `"${name}" başlığı yok`, `"${name}" başlığı olmamalıydı`);
        const pass = expected instanceof RegExp ? expected.test(value ?? '') : value === expected;
        return check(pass, `"${name}" başlığı ${show(String(expected))} bekleniyordu, gelen ${show(value)}`, `"${name}" başlığı ${show(String(expected))} olmamalıydı`);
      },
    };
    return matchers;
  };
  return (actual) => ({ ...build(actual, false), not: build(actual, true) });
}

function createHttp({ requestTimeoutMs, onExchange }) {
  async function send(method, url, options = {}, defaults = {}) {
    const headers = { ...(defaults.headers || {}), ...(options.headers || {}) };
    for (const [key, value] of Object.entries(headers)) if (value === undefined || value === null) delete headers[key];
    const base = defaults.baseUrl ? String(defaults.baseUrl).replace(/\/+$/u, '') : '';
    const target = /^https?:\/\//iu.test(url) ? url : `${base}${String(url).startsWith('/') || !base ? '' : '/'}${url}`;
    let parsed;
    try { parsed = new URL(target); } catch { throw new Error(`Geçersiz URL: ${target}. Tam bir http(s) adresi ya da baseUrl gerekir.`); }
    if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('Yalnızca http(s) adreslerine istek atılabilir.');
    for (const [key, value] of Object.entries(options.query || {})) {
      if (value === undefined || value === null) continue;
      for (const item of Array.isArray(value) ? value : [value]) parsed.searchParams.append(key, String(item));
    }
    let body;
    if (options.json !== undefined) {
      body = JSON.stringify(options.json);
      if (!Object.keys(headers).some((key) => key.toLowerCase() === 'content-type')) headers['Content-Type'] = 'application/json';
    } else if (options.form !== undefined) {
      body = new URLSearchParams(options.form).toString();
      if (!Object.keys(headers).some((key) => key.toLowerCase() === 'content-type')) headers['Content-Type'] = 'application/x-www-form-urlencoded';
    } else if (options.body !== undefined) {
      // FormData (file upload), Blob and bytes go out untouched; plain objects become JSON.
      const raw = options.body instanceof FormData || options.body instanceof Blob || options.body instanceof Uint8Array || options.body instanceof ArrayBuffer;
      body = typeof options.body === 'string' || raw ? options.body : JSON.stringify(options.body);
    }

    const timeoutMs = Number(options.timeoutMs) || requestTimeoutMs;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const started = performance.now();
    const describeBody = () => {
      if (typeof body === 'string') return body.slice(0, 24_000);
      if (body instanceof FormData) return `[multipart] ${[...body.entries()].map(([key, value]) => (typeof value === 'string' ? `${key}=${value.slice(0, 200)}` : `${key}=<dosya ${value.name || ''} ${value.type || ''} ${value.size} B>`)).join(' · ')}`;
      return `[ikili veri ${body.size ?? body.byteLength} B]`;
    };
    const exchange = { request: { method, url: parsed.toString(), headers, ...(body ? { body: describeBody() } : {}) } };
    try {
      const raw = await fetch(parsed, { method, headers, body, signal: controller.signal });
      const bytes = new Uint8Array(await raw.arrayBuffer());
      const contentType = raw.headers.get('content-type') || '';
      const binary = /^(image|audio|video|font)\/|application\/(octet-stream|pdf|zip)/iu.test(contentType);
      const text = binary ? '' : new TextDecoder().decode(bytes.subarray(0, 2_000_000));
      const durationMs = Math.round(performance.now() - started);
      const responseHeaders = {};
      raw.headers.forEach((value, key) => { responseHeaders[key.toLowerCase()] = value; });
      let json;
      if (text) { try { json = JSON.parse(text); } catch { json = undefined; } }
      exchange.response = { status: raw.status, statusText: raw.statusText, headers: responseHeaders, body: binary ? `[ikili yanıt · ${contentType} · ${bytes.length} B]` : text.slice(0, 24_000), truncated: text.length > 24_000, sizeBytes: bytes.length, durationMs };
      onExchange(exchange);
      return { status: raw.status, ok: raw.ok, headers: responseHeaders, text, json, body: json ?? text, bytes, sizeBytes: bytes.length, durationMs };
    } catch (error) {
      const message = error?.name === 'AbortError'
        ? `${method} ${parsed.pathname} ${timeoutMs} ms içinde yanıt vermedi`
        : `${method} ${parsed.origin}${parsed.pathname} gönderilemedi: ${error?.cause?.code || error?.cause?.message || error?.message}`;
      exchange.error = message;
      onExchange(exchange);
      throw new Error(message);
    } finally {
      clearTimeout(timer);
    }
  }

  const bind = (defaults) => {
    const client = {};
    for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']) {
      client[method.toLowerCase()] = (url, options) => send(method, url, options, defaults);
    }
    client.request = (method, url, options) => send(String(method).toUpperCase(), url, options, defaults);
    /** A client with a base address and default headers: http.client({ baseUrl, headers }). */
    client.client = (next = {}) => bind({ baseUrl: next.baseUrl ?? defaults.baseUrl, headers: { ...(defaults.headers || {}), ...(next.headers || {}) } });
    return client;
  };
  return bind({});
}

async function main() {
  const job = await readJob();
  const tests = [];
  let current = null;
  const setup = { name: 'Hazırlık', exchanges: [], logs: [] };

  const record = (kind, payload) => { (current || setup)[kind].push(payload); };
  const log = (...parts) => record('logs', parts.map((part) => (typeof part === 'string' ? part : show(part, 2_000))).join(' '));
  const http = createHttp({ requestTimeoutMs: job.requestTimeoutMs || 30_000, onExchange: (exchange) => record('exchanges', exchange) });
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, Math.min(Number(ms) || 0, 60_000)));
  const secret = (value) => { if (value !== undefined && value !== null && String(value).length >= 6) emit({ type: 'secret', value: String(value) }); return value; };
  /** Repeat until the callback stops throwing: retry(async () => { … }, { attempts: 10, delayMs: 1000 }). */
  const retry = async (callback, { attempts = 5, delayMs = 1_000 } = {}) => {
    let last;
    for (let number = 1; number <= attempts; number += 1) {
      try { return await callback(number); } catch (error) { last = error; if (number < attempts) await sleep(delayMs); }
    }
    throw new Error(`${attempts} denemede sağlanamadı: ${last?.message || last}`);
  };
  const test = (name, callback) => { tests.push({ name: String(name), callback, skip: false }); };
  test.skip = (name, callback) => { tests.push({ name: String(name), callback, skip: true }); };
  test.only = (name, callback) => { tests.push({ name: String(name), callback, skip: false, only: true }); };

  /** Signing and hashing, e.g. a webhook's X-Hub-Signature-256. */
  const crypto = Object.freeze({
    hmacSha256: (key, data, encoding = 'hex') => createHmac('sha256', String(key)).update(data).digest(encoding),
    sha256: (data, encoding = 'hex') => createHash('sha256').update(data).digest(encoding),
    uuid: () => randomUUID(),
    base64: (data) => Buffer.from(data).toString('base64'),
  });
  /** Small payloads for upload endpoints: files.png(), files.text('a,b', 'text/csv'), files.fromBase64(…). */
  const files = Object.freeze({
    png: (name = 'pixel.png') => new File([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64')], name, { type: 'image/png' }),
    text: (content, type = 'text/plain', name = 'dosya.txt') => new File([String(content)], name, { type }),
    fromBase64: (base64, type = 'application/octet-stream', name = 'dosya.bin') => new File([Buffer.from(String(base64), 'base64')], name, { type }),
  });

  const scope = {
    test, http, crypto, files, expect: createExpect(), env: Object.freeze({ ...(job.env || {}) }), log, sleep, retry, secret,
    console: { log, info: log, warn: log, error: log, debug: log },
    // Not part of the test API; hidden so a script cannot lean on the host process.
    process: undefined, require: undefined, globalThis: undefined, global: undefined,
  };
  const failure = (error) => {
    const line = scriptLine(error);
    return `${error?.message || String(error)}${line ? ` (satır ${line})` : ''}`;
  };

  // Top level: registers tests and may prepare shared state (e.g. a login).
  try {
    const body = `"use strict";\n${job.code}\n`;
    await new AsyncFunction(...Object.keys(scope), body)(...Object.values(scope));
  } catch (error) {
    emit({ type: 'setup', ...setup });
    emit({ type: 'fatal', error: error instanceof SyntaxError ? `Sözdizimi hatası: ${error.message}` : failure(error) });
    return;
  }
  if (setup.exchanges.length || setup.logs.length) emit({ type: 'setup', ...setup });
  if (!tests.length) { emit({ type: 'fatal', error: 'Script hiç test tanımlamıyor. En az bir test("ad", async () => { … }) yaz.' }); return; }

  const only = tests.some((item) => item.only);
  for (const [index, item] of tests.entries()) {
    const id = `test-${index + 1}`;
    if (item.skip || (only && !item.only)) { emit({ type: 'test', id, name: item.name, status: 'skipped', durationMs: 0, exchanges: [], logs: [] }); continue; }
    current = { exchanges: [], logs: [] };
    emit({ type: 'start', id, name: item.name });
    const started = performance.now();
    let error = null;
    try { await item.callback(); } catch (caught) { error = failure(caught); }
    emit({ type: 'test', id, name: item.name, status: error ? 'failed' : 'passed', error, durationMs: Math.round(performance.now() - started), ...current });
    current = null;
  }
  emit({ type: 'done' });
}

main().catch((error) => emit({ type: 'fatal', error: error?.message || String(error) })).finally(() => {
  // Open sockets from keep-alive must not hold the process after the last test.
  process.stdout.write('', () => process.exit(0));
});
