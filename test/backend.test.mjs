import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';

import { createApp } from '../server/server.js';
import { createLocalExecutor } from '../server/services/executor.js';
import { buildCall, createRunContext, evaluateAssertion, evaluatePath, parsePath } from '../server/services/api-engine.js';
import { validateBackendConfig } from '../server/utils/backend-validation.js';
import { parseCurl } from '../src/lib/curl.js';
import { runScript } from '../server/services/script-runner.js';
import { isBlockedAddress, loadOpenApi, summarizeOpenApi } from '../server/services/openapi.js';
import { baseVariableFor, endpointToScript } from '../src/lib/backend.js';

process.env.MONGODB_DISABLED = 'true';

const check = (assertion, json, extra = {}) => evaluateAssertion(
  { id: 'a', target: 'json', path: '', op: 'equals', value: '', ...assertion },
  { status: 200, headers: { 'x-request-id': 'abc' }, text: JSON.stringify(json), json, durationMs: 12, ...extra },
);

describe('api engine: paths and assertions', () => {
  const body = {
    isSuccess: true,
    data: { total: 12, items: [{ name: 'a', sent: 9, rate: null }, { name: 'b', sent: 4, rate: 0.5 }, { name: 'c', sent: 4 }] },
  };

  it('parses dotted, indexed, wildcard and quoted paths', () => {
    assert.deepEqual(parsePath('data.items[0].name'), [{ key: 'data' }, { key: 'items' }, { index: 0 }, { key: 'name' }]);
    assert.deepEqual(parsePath('$.data["odd key"][*]'), [{ key: 'data' }, { key: 'odd key' }, { wildcard: true }]);
    assert.deepEqual(parsePath(''), []);
  });

  it('resolves single values, negative indexes and wildcards', () => {
    assert.equal(evaluatePath(body, 'data.items[-1].name').matches[0].value, 'c');
    assert.equal(evaluatePath(body, 'data.missing.deep').matches[0].found, false);
    assert.deepEqual(evaluatePath(body, 'data.items[*].sent').matches.map((match) => match.value), [9, 4, 4]);
  });

  it('compares values loosely across JSON types but strictly on structure', () => {
    assert.equal(check({ path: 'data.total', value: '12' }, body).passed, true);
    assert.equal(check({ path: 'isSuccess', value: 'true' }, body).passed, true);
    assert.equal(check({ path: 'data.total', value: '13' }, body).passed, false);
    assert.equal(check({ path: 'data.items[0]', value: '{"name":"a","sent":9,"rate":null}' }, body).passed, true);
  });

  it('distinguishes a missing field from a null one', () => {
    assert.equal(check({ path: 'data.items[0].rate', op: 'exists' }, body).passed, true);
    assert.equal(check({ path: 'data.items[0].rate', op: 'isNull' }, body).passed, true);
    assert.equal(check({ path: 'data.items[0].click', op: 'notExists' }, body).passed, true);
    assert.equal(check({ path: 'data.nope', op: 'equals', value: '1' }, body).passed, false);
  });

  it('applies wildcard checks to every element', () => {
    assert.equal(check({ path: 'data.items[*].sent', op: 'type', value: 'number' }, body).passed, true);
    assert.equal(check({ path: 'data.items[*].sent', op: 'gte', value: '5' }, body).passed, false);
    // "rate" is absent from the third item.
    assert.equal(check({ path: 'data.items[*].rate', op: 'exists' }, body).passed, false);
    assert.equal(check({ path: 'data.items[*].click', op: 'notExists' }, body).passed, true);
    assert.equal(check({ path: 'data.items[*].rate', op: 'type', value: 'number|null' }, body).passed, false);
  });

  it('checks ordering and sizes of collections', () => {
    assert.equal(check({ path: 'data.items[*].sent', op: 'sortedDesc' }, body).passed, true);
    assert.equal(check({ path: 'data.items[*].sent', op: 'sortedAsc' }, body).passed, false);
    assert.equal(check({ path: 'data.items', op: 'lengthLte', value: '10' }, body).passed, true);
    // With a wildcard, sizes are checked per element.
    assert.equal(check({ path: 'rows[*].cells', op: 'lengthEquals', value: '2' }, { rows: [{ cells: [1, 2] }, { cells: [1] }] }).passed, false);
    assert.equal(check({ path: 'rows[*].cells', op: 'lengthEquals', value: '2' }, { rows: [{ cells: [1, 2] }, { cells: [3, 4] }] }).passed, true);
    assert.equal(check({ path: 'data.items', op: 'empty' }, body).passed, false);
    assert.equal(check({ path: 'data.items', op: 'notEmpty' }, { data: { items: [] } }).passed, false);
  });

  it('asserts on status, headers, raw body and time', () => {
    assert.equal(check({ target: 'status', op: 'oneOf', value: '200,201' }, body).passed, true);
    assert.equal(check({ target: 'status', value: '404' }, body).passed, false);
    assert.equal(check({ target: 'header', path: 'X-Request-Id', op: 'matches', value: '^[a-z]+$' }, body).passed, true);
    assert.equal(check({ target: 'header', path: 'retry-after', op: 'notExists' }, body).passed, true);
    assert.equal(check({ target: 'body', op: 'contains', value: 'isSuccess' }, body).passed, true);
    assert.equal(check({ target: 'time', op: 'lt', value: '10' }, body).passed, false);
  });

  it('reports a non-JSON response instead of throwing', () => {
    const outcome = evaluateAssertion({ id: 'a', target: 'json', path: 'data', op: 'exists', value: '' }, { status: 502, headers: {}, text: '<html>', json: undefined, durationMs: 1 });
    assert.equal(outcome.passed, false);
    assert.match(outcome.message, /JSON değil/u);
  });
});

describe('api engine: variables', () => {
  it('interpolates variables and built-ins and names the undefined one', () => {
    const context = createRunContext({ variables: [{ key: 'base', value: 'https://api.test' }], now: () => new Date('2026-11-12T10:00:00Z') });
    assert.equal(context.interpolate('{{base}}/x?from={{$today-7}}&to={{ $today }}'), 'https://api.test/x?from=2026-11-05&to=2026-11-12');
    assert.throws(() => context.interpolate('{{nope}}'), /Tanımsız değişken: \{\{nope\}\}/u);
  });

  it('masks secret values everywhere they could surface', () => {
    const context = createRunContext({ variables: [{ key: 'key', value: 'sk_live_123456', secret: true }] });
    assert.equal(context.mask('url?k=sk_live_123456'), 'url?k=[REDACTED]');
  });

  it('skips a shared header whose variable is not known yet, and lets a request override it', () => {
    const context = createRunContext({ variables: [{ key: 'base', value: 'https://api.test' }] });
    const request = validateBackendConfig({ requests: [{ method: 'post', url: '{{base}}/login', bodyType: 'json', body: '{"a":1}', headers: [{ key: 'accept', value: 'text/plain' }], query: [{ key: 'q', value: 'a b' }] }] }).requests[0];
    const call = buildCall(request, context, [{ key: 'Authorization', value: 'Bearer {{token}}' }, { key: 'Accept', value: 'application/json' }]);
    assert.equal(call.url, 'https://api.test/login?q=a+b');
    assert.deepEqual(call.headers, { accept: 'text/plain', 'Content-Type': 'application/json' });
  });

  it('rejects malformed suites with a readable reason', () => {
    assert.throws(() => validateBackendConfig({ requests: [] }), /En az bir istek/u);
    assert.throws(() => validateBackendConfig({ requests: [{ url: 'x', assertions: [{ target: 'json', path: 'a', op: 'equals' }] }] }), /beklenen değer gerekli/u);
    assert.throws(() => validateBackendConfig({ requests: [{ url: 'x', extract: [{ name: '1bad', path: 'a' }] }] }), /değişken adı/u);
  });
});

describe('curl import', () => {
  it('decodes Chrome $\'…\' escapes, UTF-8 basic auth and -G data', () => {
    const chrome = String.raw`curl 'https://x.test/login' -H 'content-type: application/json' --data-raw $'{"password":"Test123\u0021","ok":"\x41\101"}'`;
    assert.equal(JSON.parse(parseCurl(chrome).body).password, 'Test123!');
    assert.equal(JSON.parse(parseCurl(chrome).body).ok, 'AA');
    const auth = parseCurl("curl -u 'ali:şifre' https://x.test").headers.find((header) => header.key === 'Authorization').value;
    assert.equal(Buffer.from(auth.slice(6), 'base64').toString('utf8'), 'ali:şifre');
    assert.deepEqual(parseCurl("curl -G -d 'q=a%20b' https://x.test/s").query.map(({ key, value }) => [key, value]), [['q', 'a b']]);
  });

  it('reads method, headers, query and a JSON body', () => {
    const parsed = parseCurl(`curl -X PATCH 'https://api.test/v1/apps/1?expand=a&x=1' \\\n  -H 'Authorization: Bearer abc' -H "Content-Type: application/json" \\\n  --data-raw '{"name":"x"}' --compressed`);
    assert.equal(parsed.method, 'PATCH');
    assert.equal(parsed.url, 'https://api.test/v1/apps/1');
    assert.deepEqual(parsed.query.map(({ key, value }) => [key, value]), [['expand', 'a'], ['x', '1']]);
    assert.deepEqual(parsed.headers.map((header) => header.key), ['Authorization']);
    assert.equal(parsed.bodyType, 'json');
    assert.deepEqual(JSON.parse(parsed.body), { name: 'x' });
  });

  it('defaults to POST with data and GET without, and rejects other commands', () => {
    assert.equal(parseCurl('curl https://api.test -d a=1').method, 'POST');
    assert.equal(parseCurl('curl https://api.test -d a=1').bodyType, 'form');
    assert.equal(parseCurl('curl -s https://api.test').method, 'GET');
    assert.throws(() => parseCurl('wget https://api.test'), /curl/u);
  });
});

/** A small stand-in for a Gateway-style API. */
function fakeApi() {
  const seen = [];
  let healthCalls = 0;
  const server = http.createServer((request, response) => {
    let raw = '';
    request.on('data', (chunk) => { raw += chunk; });
    request.on('end', () => {
      const url = new URL(request.url, 'http://x');
      seen.push({ method: request.method, path: url.pathname, query: Object.fromEntries(url.searchParams), headers: request.headers, body: raw });
      const send = (status, payload) => {
        response.writeHead(status, { 'content-type': 'application/json', 'x-request-id': '0190a000-0000-7000-8000-000000000001' });
        response.end(JSON.stringify(payload));
      };
      if (url.pathname === '/auth/token') {
        const { password } = JSON.parse(raw || '{}');
        return password === 'hunter2-secret' ? send(200, { isSuccess: true, data: { accessToken: 'jwt-abcdef-123456' } }) : send(401, { isSuccess: false, errors: { code: 'AUTH_001' } });
      }
      if (url.pathname === '/health') { healthCalls += 1; return send(healthCalls < 3 ? 503 : 200, { status: healthCalls < 3 ? 'degraded' : 'ok' }); }
      if (request.headers.authorization !== 'Bearer jwt-abcdef-123456') return send(401, { isSuccess: false, errors: { code: 'AUTH_002' } });
      if (url.pathname === '/apps') return send(200, { isSuccess: true, data: { items: [{ id: 'app_1', sent: 7 }, { id: 'app_2', sent: 3 }], total: 2 } });
      if (url.pathname === '/apps/app_1') return send(200, { isSuccess: true, data: { id: 'app_1', apiKey: 'should-never-be-stored' } });
      return send(404, { isSuccess: false, errors: { code: 'NOT_FOUND' } });
    });
  });
  return { server, seen, reset: () => { seen.length = 0; healthCalls = 0; } };
}

describe('backend suites end to end', () => {
  const api = fakeApi();
  let target;
  let base;
  let call;
  let token;
  let appServer;

  const suite = (overrides = {}) => ({
    name: 'apps-contract',
    type: 'backend',
    backendConfig: {
      headers: [{ key: 'Authorization', value: 'Bearer {{token}}' }],
      requests: [
        { id: 'login', name: 'Giriş', method: 'POST', url: '{{core_url}}/auth/token', bodyType: 'json', body: '{"email":"{{email}}","password":"{{password}}"}', assertions: [{ target: 'status', op: 'equals', value: '200' }], extract: [{ name: 'token', source: 'json', path: 'data.accessToken' }] },
        { id: 'list', name: 'Liste', method: 'GET', url: '{{core_url}}/apps', query: [{ key: 'size', value: '10' }], assertions: [{ target: 'status', op: 'equals', value: '200' }, { target: 'json', path: 'data.items[*].sent', op: 'sortedDesc' }, { target: 'header', path: 'x-request-id', op: 'matches', value: '^[0-9a-f-]{36}$' }], extract: [{ name: 'first', source: 'json', path: 'data.items[0].id' }] },
        { id: 'detail', name: 'Detay', method: 'GET', url: '{{core_url}}/apps/{{first}}', assertions: [{ target: 'json', path: 'data.id', op: 'equals', value: '{{first}}' }] },
      ],
      ...overrides,
    },
  });

  before(async () => {
    await new Promise((resolve) => api.server.listen(0, '127.0.0.1', resolve));
    target = `http://127.0.0.1:${api.server.address().port}`;
  });
  after(() => { api.server.close(); appServer?.close(); });

  beforeEach(async () => {
    api.reset();
    appServer?.close();
    const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), 'gts-backend-'));
    const app = createApp({
      rootDir,
      executor: createLocalExecutor({ rootDir: path.join(rootDir, 'runtime') }),
      jenkinsService: { configured: true, run: async () => { throw new Error('Explicit local mode must not call Jenkins'); } },
      slack: { verify: async () => ({}), shareRun: async () => ({}) },
      runnerMode: 'local',
      clientDir: null,
      appSecret: 'test-secret',
      recorders: { forUser: () => ({ status: () => ({ running: false }) }), stopAll: async () => {} },
    });
    appServer = app.listen(0, '127.0.0.1');
    await once(appServer, 'listening');
    base = `http://127.0.0.1:${appServer.address().port}`;
    call = async (method, url, { body, as = token } = {}) => {
      const response = await fetch(base + url, { method, headers: { 'content-type': 'application/json', ...(as ? { authorization: `Bearer ${as}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
      return { status: response.status, json: await response.json() };
    };
    token = (await call('POST', '/api/auth/register', { as: null, body: { username: 'burkay', password: 'Passw0rd!long', displayName: 'Burkay' } })).json.token;
  });

  const createEnvironment = async (password = 'hunter2-secret') => (await call('POST', '/api/backend/environments', {
    body: { name: 'Staging', variables: [{ key: 'core_url', value: target }, { key: 'email', value: 'qa@example.com' }, { key: 'password', value: password, secret: true }] },
  })).json;

  it('never returns a secret value and keeps it when saved empty', async () => {
    const created = await createEnvironment();
    assert.deepEqual(created.variables[2], { key: 'password', secret: true, value: '', hasValue: true });
    assert.equal(created.production, false);
    const live = await call('PUT', `/api/backend/environments/${created.id}`, { body: { name: 'Staging', production: true, variables: created.variables } });
    assert.equal(live.json.production, true);
    const updated = await call('PUT', `/api/backend/environments/${created.id}`, { body: { name: 'Staging', variables: [...created.variables.slice(0, 2), { key: 'password', value: '', secret: true }] } });
    assert.equal(updated.json.variables[2].hasValue, true);
    // The kept secret still works: a real run logs in with it.
    await call('POST', '/api/tests', { body: suite({ environment: created.id }) });
    const run = await call('POST', '/api/runs', { body: { name: 'apps-contract' } });
    assert.equal(run.json.status, 'passed');
  });

  it('runs a chained suite locally, stores it and masks every secret', async () => {
    const environment = await createEnvironment();
    const saved = await call('POST', '/api/tests', { body: suite({ environment: environment.id }) });
    assert.equal(saved.status, 201);

    const run = await call('POST', '/api/runs', { body: { name: 'apps-contract' } });
    assert.equal(run.status, 200);
    assert.equal(run.json.status, 'passed');
    assert.equal(run.json.executor, 'local');
    assert.deepEqual(run.json.steps.map((step) => step.status), ['passed', 'passed', 'passed']);
    assert.deepEqual(run.json.environment, { id: environment.id, name: 'Staging' });
    assert.equal(api.seen[1].headers.authorization, 'Bearer jwt-abcdef-123456');
    assert.equal(api.seen[1].query.size, '10');
    assert.equal(api.seen[2].path, '/apps/app_1');
    // The login request must not carry the shared header whose token did not exist yet.
    assert.equal(api.seen[0].headers.authorization, undefined);

    const stored = JSON.stringify((await call('GET', `/api/runs/${run.json.runId}`)).json);
    for (const secret of ['hunter2-secret', 'jwt-abcdef-123456', 'should-never-be-stored']) assert.equal(stored.includes(secret), false, `${secret} leaked into the stored run`);
    assert.match(stored, /\[REDACTED\]/u);
  });

  it('fails with the reason and skips the chain after a failed critical request', async () => {
    const environment = await createEnvironment('wrong-password');
    await call('POST', '/api/tests', { body: suite({ environment: environment.id }) });
    const run = await call('POST', '/api/runs', { body: { name: 'apps-contract' } });
    assert.equal(run.json.status, 'failed');
    assert.deepEqual(run.json.steps.map((step) => step.status), ['failed', 'skipped', 'skipped']);
    assert.match(run.json.steps[0].error, /beklenen 200, gelen 401/u);
    assert.equal(api.seen.length, 1);
  });

  it('reports failed assertions per request without stopping independent requests', async () => {
    const environment = await createEnvironment();
    const draft = suite({ environment: environment.id });
    draft.backendConfig.requests[1].assertions.push({ target: 'json', path: 'data.total', op: 'equals', value: '99' });
    draft.backendConfig.requests[1].critical = false;
    draft.backendConfig.requests[2].url = '{{core_url}}/apps/app_1';
    draft.backendConfig.requests[2].assertions = [{ target: 'status', op: 'equals', value: '200' }];
    const tried = await call('POST', '/api/backend/try', { body: { backendConfig: draft.backendConfig } });
    assert.equal(tried.json.status, 'failed');
    assert.deepEqual(tried.json.steps.map((step) => step.status), ['passed', 'failed', 'passed']);
    assert.equal(tried.json.steps[1].http.assertions.filter((item) => !item.passed).length, 1);
    // A draft run leaves no trace in history.
    assert.deepEqual((await call('GET', '/api/runs')).json, []);
  });

  it('tries the chain only up to the chosen request', async () => {
    const environment = await createEnvironment();
    const tried = await call('POST', '/api/backend/try', { body: { backendConfig: suite({ environment: environment.id }).backendConfig, only: 'list' } });
    assert.deepEqual(tried.json.steps.map((step) => step.stepId), ['login', 'list']);
  });

  it('retries until the assertions hold', async () => {
    const environment = await createEnvironment();
    const tried = await call('POST', '/api/backend/try', { body: { environment: environment.id, backendConfig: { requests: [{ id: 'health', method: 'GET', url: '{{core_url}}/health', retry: { attempts: 5, delayMs: 0 }, assertions: [{ target: 'json', path: 'status', op: 'equals', value: 'ok' }] }] } } });
    assert.equal(tried.json.status, 'passed');
    assert.equal(tried.json.steps[0].http.attempts, 3);
  });

  it('lets a run pick another environment and explains a deleted one', async () => {
    const staging = await createEnvironment();
    const broken = (await call('POST', '/api/backend/environments', { body: { name: 'Broken', variables: [{ key: 'core_url', value: target }, { key: 'email', value: 'x' }, { key: 'password', value: 'nope-nope', secret: true }] } })).json;
    await call('POST', '/api/tests', { body: suite({ environment: staging.id }) });
    assert.equal((await call('POST', '/api/runs', { body: { name: 'apps-contract', environment: broken.id } })).json.status, 'failed');

    const inUse = await call('DELETE', `/api/backend/environments/${staging.id}`);
    assert.equal(inUse.status, 409);
    assert.equal((await call('DELETE', `/api/backend/environments/${broken.id}`)).status, 200);
    const gone = await call('POST', '/api/runs', { body: { name: 'apps-contract', environment: broken.id } });
    assert.equal(gone.status, 409);
    assert.equal(gone.json.code, 'ENVIRONMENT_MISSING');
  });

  it('runs without an environment when the caller picks none instead of using the saved default', async () => {
    const staging = await createEnvironment();
    await call('POST', '/api/tests', { body: suite({ environment: staging.id }) });
    // Saved default: the variables resolve and the suite passes.
    assert.equal((await call('POST', '/api/runs', { body: { name: 'apps-contract' } })).json.environment?.id, staging.id);
    // Explicit "no environment" must not fall back to the saved one.
    const none = await call('POST', '/api/runs', { body: { name: 'apps-contract', environment: null } });
    assert.equal(none.json.environment, null);
    assert.equal(none.json.status, 'failed');
  });

  it('stops a catastrophic matches pattern instead of freezing the server', () => {
    const started = Date.now();
    const outcome = evaluateAssertion({ id: 'slow', target: 'body', op: 'matches', value: '(a+)+$' }, { status: 200, headers: {}, text: `${'a'.repeat(40)}b` });
    assert.equal(outcome.passed, false);
    assert.match(outcome.message, /ms içinde değerlendirilemedi/u);
    assert.ok(Date.now() - started < 2_000);
    assert.equal(evaluateAssertion({ id: 'ok', target: 'status', op: 'matches', value: '^2\\d\\d$' }, { status: 201, headers: {}, text: '' }).passed, true);
  });

  it('keeps backend suites out of the browser-test list and visitors read-only', async () => {
    await call('POST', '/api/tests', { body: suite() });
    await call('POST', '/api/tests', { body: { name: 'ui-flow', type: 'e2e', steps: [{ testButton: 'Goto URL', selectedStep: 'https://example.com' }] } });
    assert.deepEqual((await call('GET', '/api/tests')).json.map((test) => test.name), ['ui-flow']);
    const backend = (await call('GET', '/api/tests?scope=backend')).json;
    assert.deepEqual(backend.map((test) => [test.name, test.requestCount, test.assertionCount]), [['apps-contract', 3, 5]]);

    const invite = (await call('POST', '/api/account/invites', { body: { role: 'visitor' } })).json;
    const visitor = (await call('POST', '/api/auth/register', { as: null, body: { username: 'guest', password: 'Passw0rd!long', inviteCode: invite.code } })).json.token;
    assert.equal((await call('POST', '/api/backend/environments', { as: visitor, body: { name: 'X' } })).status, 403);
    assert.equal((await call('POST', '/api/backend/try', { as: visitor, body: { backendConfig: suite().backendConfig } })).status, 403);
  });

  const scriptSuite = (script, extra = {}) => ({ name: 'apps-script', type: 'backend', backendConfig: { mode: 'script', script, ...extra } });
  const SCRIPT = `
const core = http.client({ baseUrl: env.core_url });
const login = await core.post('/auth/token', { json: { email: env.email, password: env.password } });
expect(login).toHaveStatus(200);
const api = core.client({ headers: { Authorization: 'Bearer ' + secret(login.json.data.accessToken) } });

test('liste azalan sırada', async () => {
  const res = await api.get('/apps', { query: { size: 10 } });
  expect(res).toHaveStatus(200);
  expect(res).toHaveHeader('x-request-id', /^[0-9a-f-]{36}$/);
  expect(res.json.data.items.map((item) => item.sent)).toBeSorted('desc');
  expect(res.json).toHaveProperty('data.total', 2);
  log('ilk uygulama', res.json.data.items[0].id);
});

test('detay', async () => {
  const res = await api.get('/apps/app_1');
  expect(res.json.data.id).toBe('app_1');
});

test('bilerek kırmızı', async () => {
  const res = await api.get('/apps/yok');
  expect(res).toHaveStatus(200);
});

test.skip('henüz hazır değil', async () => { throw new Error('çalışmamalı'); });
`;

  it('runs a script suite: tests become steps, secrets stay masked, failures name the line', async () => {
    const environment = await createEnvironment();
    assert.equal((await call('POST', '/api/tests', { body: scriptSuite(SCRIPT, { environment: environment.id }) })).status, 201);
    const run = await call('POST', '/api/runs', { body: { name: 'apps-script' } });
    assert.equal(run.json.status, 'failed');
    assert.deepEqual(run.json.steps.map((step) => [step.name, step.status]), [
      ['Hazırlık', 'passed'], ['liste azalan sırada', 'passed'], ['detay', 'passed'], ['bilerek kırmızı', 'failed'], ['henüz hazır değil', 'skipped'],
    ]);
    const failed = run.json.steps[3];
    assert.match(failed.error, /HTTP 200 bekleniyordu, gelen 404/u);
    assert.match(failed.error, /satır 23/u);
    assert.equal(failed.script.exchanges[0].response.status, 404);
    assert.deepEqual(run.json.steps[1].script.logs, ['ilk uygulama app_1']);
    assert.equal(api.seen[1].headers.authorization, 'Bearer jwt-abcdef-123456');

    const stored = JSON.stringify((await call('GET', `/api/runs/${run.json.runId}`)).json);
    for (const value of ['hunter2-secret', 'jwt-abcdef-123456', 'should-never-be-stored']) assert.equal(stored.includes(value), false, `${value} leaked into the stored run`);
    assert.deepEqual((await call('GET', '/api/tests?scope=backend')).json.map((test) => [test.name, test.mode, test.testCount]), [['apps-script', 'script', 3]]);
  });

  it('reports a failing preparation, a syntax error and an empty script clearly', async () => {
    const environment = await createEnvironment('wrong-password');
    const tryScript = async (script) => (await call('POST', '/api/backend/try', { body: { environment: environment.id, backendConfig: scriptSuite(script).backendConfig } })).json;

    const prepared = await tryScript(SCRIPT);
    assert.equal(prepared.status, 'failed');
    assert.deepEqual(prepared.steps.map((step) => [step.name, step.status]), [['Hazırlık', 'failed']]);
    assert.match(prepared.steps[0].error, /HTTP 200 bekleniyordu, gelen 401.*satır 4/u);

    const syntax = await tryScript('test("x", async () => { const = 1; });');
    assert.match(syntax.steps[0].error, /Sözdizimi hatası/u);
    const empty = await tryScript('const a = 1;');
    assert.match(empty.steps[0].error, /hiç test tanımlamıyor/u);
    assert.equal((await call('POST', '/api/tests', { body: scriptSuite('   ') })).status, 400);
  });

  it('reports an undefined variable by name', async () => {
    const tried = await call('POST', '/api/backend/try', { body: { backendConfig: { requests: [{ method: 'GET', url: '{{core_url}}/health' }] } } });
    assert.equal(tried.json.status, 'failed');
    assert.match(tried.json.steps[0].error, /Tanımsız değişken: \{\{core_url\}\}/u);
  });
});

describe('script isolation', () => {
  const run = (code, options = {}) => runScript({ code, timeoutMs: 15_000, ...options });

  it('keeps the host out of reach: no file system, no processes, no server environment', async () => {
    process.env.GTS_ISOLATION_PROBE = 'server-only-value';
    const outcome = await run(`
test('fs', async () => { const fs = await import('node:fs'); fs.readFileSync('/etc/hosts'); });
test('exec', async () => { const cp = await import('node:child_process'); cp.execSync('id'); });
test('env', async () => { const p = await import('node:process'); expect(p.env.GTS_ISOLATION_PROBE).toBeUndefined(); expect(JSON.stringify(p.env)).not.toContain('server-only-value'); });
test('globals', async () => { expect(typeof process).toBe('undefined'); expect(typeof require).toBe('undefined'); });
`);
    delete process.env.GTS_ISOLATION_PROBE;
    assert.equal(outcome.isolated, true);
    assert.deepEqual(outcome.tests.map((item) => item.status), ['failed', 'failed', 'passed', 'passed']);
    assert.match(outcome.tests[0].error, /Access to this API has been restricted|ERR_ACCESS_DENIED/u);
    assert.match(outcome.tests[1].error, /Access to this API has been restricted|ERR_ACCESS_DENIED/u);
  });

  it('signs payloads, uploads files and reads binary responses', async () => {
    const seen = {};
    const server = http.createServer((request, response) => {
      const chunks = [];
      request.on('data', (chunk) => chunks.push(chunk));
      request.on('end', () => {
        const raw = Buffer.concat(chunks);
        if (request.url === '/upload') { seen.upload = { type: request.headers['content-type'], body: raw.toString('latin1') }; response.writeHead(201, { 'content-type': 'application/json' }); return response.end('{"id":"m1"}'); }
        if (request.url === '/hook') { seen.signature = request.headers['x-hub-signature-256']; seen.payload = raw.toString(); response.writeHead(200); return response.end('OK'); }
        response.writeHead(200, { 'content-type': 'image/png' });
        return response.end(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
      });
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const outcome = await run(`
test('upload', async () => {
  const form = new FormData();
  form.append('file', files.png());
  form.append('type', 'image/png');
  const res = await http.post(env.base + '/upload', { body: form });
  expect(res).toHaveStatus(201);
});
test('webhook', async () => {
  const payload = JSON.stringify({ entry: [] });
  const res = await http.post(env.base + '/hook', { headers: { 'X-Hub-Signature-256': 'sha256=' + crypto.hmacSha256(env.key, payload) }, body: payload });
  expect(res.text).toBe('OK');
});
test('media', async () => {
  const res = await http.get(env.base + '/media');
  expect(res.sizeBytes).toBe(4);
  expect(res.bytes[1]).toBe(0x50);
});
`, { env: { base: `http://127.0.0.1:${server.address().port}`, key: 'app-secret' } });
    server.close();
    assert.deepEqual(outcome.tests.map((item) => [item.status, item.error]), [['passed', null], ['passed', null], ['passed', null]]);
    assert.match(seen.upload.type, /^multipart\/form-data; boundary=/u);
    assert.match(seen.upload.body, /filename="pixel\.png"[\s\S]*PNG/u);
    assert.equal(seen.signature, `sha256=${createHmac('sha256', 'app-secret').update(seen.payload).digest('hex')}`);
    assert.match(outcome.tests[0].exchanges[0].request.body, /^\[multipart\] file=<dosya pixel\.png image\/png \d+ B>/u);
    assert.match(outcome.tests[2].exchanges[0].response.body, /ikili yanıt/u);
  });

  it('stops a script that never finishes', async () => {
    const outcome = await run('test("loop", async () => { while (true) {} });', { timeoutMs: 1_500 });
    assert.match(outcome.fatal, /bitmedi ve durduruldu/u);
  });

  it('supports the documented matchers and retry', async () => {
    const outcome = await run(`
test('matchers', async () => {
  expect({ a: { b: [1, 2] } }).toHaveProperty('a.b[1]', 2);
  expect([3, 2, 2]).toBeSorted('desc');
  expect('abc').toMatch(/^a/);
  expect([1, 2]).toContain(2);
  expect(null).toBeNull();
  expect(5).not.toBe(6);
  expect('x').toBeOneOf(['x', 'y']);
  expect([]).toBeEmpty();
  expect(1.5).toBeType('number');
});
test('retry', async () => {
  let calls = 0;
  const value = await retry(async () => { calls += 1; expect(calls).toBeGreaterThanOrEqual(3); return calls; }, { attempts: 5, delayMs: 1 });
  expect(value).toBe(3);
});
test('negated failure reads well', async () => { expect(1).not.toBe(1); });
`);
    assert.deepEqual(outcome.tests.map((item) => item.status), ['passed', 'passed', 'failed']);
    assert.match(outcome.tests[2].error, /1 olmamalıydı \(satır 18\)/u);
  });
});

describe('openapi endpoint browser', () => {
  it('refuses cloud metadata addresses, also behind a redirect, and caps the download', async () => {
    for (const address of ['169.254.169.254', '::ffff:169.254.169.254', 'fe80::1', 'fd00:ec2::254']) assert.equal(isBlockedAddress(address), true, address);
    for (const address of ['127.0.0.1', '10.0.0.5', '::1', 'staging-gateway.connexease.com']) assert.equal(isBlockedAddress(address), false, address);
    const noLookup = async () => [{ address: '93.184.216.34' }];
    await assert.rejects(loadOpenApi('http://169.254.169.254/latest', { lookup: noLookup, fetch: async () => { throw new Error('must not fetch'); } }), /okunamaz/u);
    await assert.rejects(loadOpenApi('http://metadata.google.internal/x', { lookup: noLookup, fetch: async () => { throw new Error('must not fetch'); } }), /okunamaz/u);
    const redirecting = async () => new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/latest/meta-data' } });
    await assert.rejects(loadOpenApi('https://docs.example.test/openapi.json', { lookup: noLookup, fetch: redirecting }), /okunamaz/u);
    const resolvesToMetadata = async () => [{ address: '169.254.169.254' }];
    await assert.rejects(loadOpenApi('https://evil.example.test/openapi.json', { lookup: resolvesToMetadata, fetch: async () => { throw new Error('must not fetch'); } }), /okunamaz/u);
    const huge = async () => new Response('x', { status: 200, headers: { 'content-length': String(50_000_000) } });
    await assert.rejects(loadOpenApi('https://docs.example.test/openapi.json', { lookup: noLookup, fetch: huge }), /çok büyük/u);
    const ok = async () => new Response(JSON.stringify({ openapi: '3.0.0', info: { title: 'T' }, paths: {} }), { status: 200 });
    assert.equal((await loadOpenApi('https://docs.example.test/openapi.json', { lookup: noLookup, fetch: ok })).title, 'T');
  });

  const spec = {
    info: { title: 'Core', version: '1' },
    components: { schemas: { Contact: { type: 'object', required: ['name'], properties: { name: { type: 'string' }, email: { type: 'string', format: 'email' } } } } },
    paths: {
      '/api/v1/applications/{app_id}': {
        patch: { summary: 'Update', tags: ['Applications'], security: [{ Bearer: [] }], parameters: [{ name: 'app_id', in: 'path', required: true }], requestBody: { content: { 'application/json': { schema: { type: 'object', required: ['contact'], properties: { contact: { $ref: '#/components/schemas/Contact' }, note: { type: 'string' } } } } } }, responses: { 200: {}, 422: {} } },
      },
      '/api/v1/applications': {
        get: { summary: 'List', tags: ['Applications'], parameters: [{ name: 'pageSize', in: 'query' }, { name: 'appId', in: 'query', required: true }], responses: { 200: {} } },
      },
      '/api/v1/wa/{app_id}/media/upload': { post: { tags: ['Media'], requestBody: { content: { 'multipart/form-data': {} } }, responses: { 201: {} } } },
    },
  };
  const variables = [
    { key: 'core_url', value: 'https://stg.test/api/v1' },
    { key: 'public_url', value: 'https://stg.test/public/api/v1' },
    { key: 'openapi_url', value: 'https://stg.test/openapi.json' },
    { key: 'other', value: 'https://elsewhere.test/api/v1' },
    { key: 'panel_password', value: '', secret: true },
  ];

  it('condenses a document into endpoints with required fields only', () => {
    const { title, endpoints } = summarizeOpenApi(spec);
    assert.equal(title, 'Core');
    assert.deepEqual(endpoints.map((item) => `${item.method} ${item.path}`), ['GET /api/v1/applications', 'PATCH /api/v1/applications/{app_id}', 'POST /api/v1/wa/{app_id}/media/upload']);
    assert.deepEqual(endpoints[1].body, { type: 'json', example: { contact: { name: '' } } });
    assert.deepEqual(endpoints[0].query, [{ name: 'pageSize', required: false }, { name: 'appId', required: true }]);
    assert.throws(() => summarizeOpenApi({ hello: 1 }), /OpenAPI dökümü döndürmedi/u);
  });

  it('picks the base address variable by origin and path, per document', () => {
    assert.equal(baseVariableFor('/api/v1/applications', 'https://stg.test/openapi.json', variables).key, 'core_url');
    assert.equal(baseVariableFor('/api/v1/wa/x/templates', 'https://stg.test/public/openapi.json', variables).key, 'public_url');
    assert.equal(baseVariableFor('/api/v1/applications', 'https://unknown.test/openapi.json', variables), null);
  });

  it('writes a runnable skeleton that reuses the script client', async () => {
    const { endpoints } = summarizeOpenApi(spec);
    const bare = endpointToScript(endpoints[0], { specUrl: 'https://stg.test/openapi.json', variables, script: '' });
    assert.match(bare, /await http\.get\(env\.core_url \+ "\/applications", \{\n\s+query: \{ appId: "" \},/u);
    assert.match(bare, /İsteğe bağlı sorgu parametreleri: pageSize/u);
    const withClient = endpointToScript(endpoints[1], { specUrl: 'https://stg.test/openapi.json', variables, script: 'const api = core.client({});' });
    assert.match(withClient, /await api\.patch\(`\/applications\/\$\{env\.app_id\}`, \{\n\s+json: \{/u);
    assert.doesNotMatch(withClient, /Authorization/u);
    const upload = endpointToScript(endpoints[2], { specUrl: 'https://stg.test/public/openapi.json', variables, script: '' });
    assert.match(upload, /form\.append\("file", files\.png\(\)\);[\s\S]*http\.post\(`\$\{env\.public_url\}\/wa\/\$\{env\.app_id\}\/media\/upload`, \{\n\s+body: form,[\s\S]*toHaveStatus\(201\)/u);
    // The generated code must at least parse and register its test.
    const outcome = await runScript({ code: `const api = { patch: async () => ({ status: 200, headers: {} }) };\n${withClient}`, env: { app_id: 'app_1' }, timeoutMs: 10_000 });
    assert.deepEqual(outcome.tests.map((item) => [item.status, item.error]), [['passed', null]]);
  });
});
