import { createMongoCollection } from '../server/storage/collection.js';
import assert from 'node:assert/strict';
import { it } from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { validateBackendRequest } from '../server/utils/backend-validation.js';
import { runRequest, createRunContext } from '../server/services/api-engine.js';
import { createLocalExecutor } from '../server/services/executor.js';
import { jenkinsRunResult } from '../server/services/jenkins-result.js';
import { parseLifecycleLogs } from '../server/services/jenkins.js';
import { buildLogRows } from '../src/lib/run-presentation.js';
import { FakePage } from './helpers/fake-page.mjs';
import { createMediaStore } from '../server/services/media.js';

const request = (overrides = {}) => validateBackendRequest({ url: 'https://fixture.invalid', ...overrides });
const run = (req, fetchFn, context = createRunContext()) => runRequest(req, context, { fetchFn, sleep: async () => {} });

it('checks 2xx by default while preserving explicit negative status assertions', async () => {
  for (const status of [200, 201, 204, 400, 500]) {
    const outcome = await run(request(), async () => new Response(null, { status }));
    assert.equal(outcome.passed, status < 300);
    assert.equal(outcome.detail.usedDefaultStatusCheck, true);
  }
  const negative = await run(request({ assertions: [{ target: 'status', op: 'equals', value: '401' }] }), async () => new Response(null, { status: 401 }));
  assert.equal(negative.passed, true);
  assert.equal(negative.detail.usedDefaultStatusCheck, false);
});

it('retains failed and successful attempt details and masks extracted secrets throughout history', async () => {
  let calls = 0;
  const context = createRunContext({ variables: [{ key: 'password', value: 'private-password', secret: true }] });
  const outcome = await run(request({ headers: [{ key: 'Authorization', value: '{{password}}' }], retry: { attempts: 3, delayMs: 0 }, extract: [{ name: 'reference', path: 'reference', source: 'json', secret: true }] }),
    async () => new Response(JSON.stringify({ reference: 'opaque-sensitive-reference' }), { status: ++calls === 1 ? 500 : 200 }), context);
  assert.equal(outcome.passed, true);
  assert.equal(outcome.detail.recovered, true);
  assert.deepEqual(outcome.detail.attemptHistory.map(a => a.response.status), [500, 200]);
  assert.deepEqual(outcome.detail.attemptHistory.map(a => a.status), ['failed', 'passed']);
  assert.equal(outcome.detail.response.status, 200);
  assert.equal(outcome.detail.attemptHistory[0].assertions[0].passed, false);
  assert.doesNotMatch(JSON.stringify(outcome), /private-password|opaque-sensitive-reference/u);
  assert.equal(context.get('reference'), 'opaque-sensitive-reference');
});

it('does not present an earlier HTTP response as the final attempt after a network error', async () => {
  let calls = 0;
  const outcome = await run(request({ retry: { attempts: 2, delayMs: 0 } }), async () => {
    if (++calls === 1) return new Response('error', { status: 500 });
    throw new Error('connection lost');
  });
  assert.equal(outcome.passed, false);
  assert.equal(outcome.detail.attemptHistory.length, 2);
  assert.equal(outcome.detail.attemptHistory[0].response.status, 500);
  assert.match(outcome.detail.attemptHistory[1].error, /connection lost/u);
  assert.equal(outcome.detail.response, undefined);
});

it('requires explicit resend permission for write methods and honors it when enabled', async () => {
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    for (const allowUnsafe of [false, true]) {
      let calls = 0;
      const outcome = await run(request({ method, retry: { attempts: 2, allowUnsafe, delayMs: 0 } }), async () => new Response(null, { status: ++calls === 1 ? 500 : 201 }));
      assert.equal(calls, allowUnsafe ? 2 : 1);
      assert.equal(outcome.passed, allowUnsafe);
      assert.equal(outcome.detail.retrySuppressed, !allowUnsafe);
    }
  }
});

async function evidenceFixture(t, failAction = false) {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), 'evidence-status-'));
  t.after(() => fs.rm(rootDir, { recursive: true, force: true }));
  const page = new FakePage({ fail: failAction ? ['locator.click', 'getByText.click'] : [] });
  page.on = () => {};
  page.screenshot = async () => { throw new Error('Screenshot storage unavailable'); };
  const browser = { newContext: async () => ({ newPage: async () => page, close: async () => {} }), close: async () => {} };
  return createLocalExecutor({ rootDir, chromium: { launch: async () => browser } }).execute({
    name: 'capture-failure', type: 'e2e', steps: [1, 2].map(n => ({ id: String(n), testButton: 'Click Button', selectedStep: '#button' })),
  }, { video: false });
}

it('continues successful E2E actions despite screenshot failures and records warning details', async (t) => {
  const result = await evidenceFixture(t);
  assert.equal(result.status, 'passed');
  assert.equal(result.steps.length, 2);
  for (const step of result.steps) {
    assert.equal(step.status, 'passed'); assert.equal(step.error, null);
    assert.equal(step.screenshotStatus, 'failed'); assert.match(step.screenshotError, /storage unavailable/u);
  }
  assert.equal(result.logs.filter(l => l.level === 'warning').length, 2);
});

it('keeps the original action failure when capturing its failure screenshot also fails', async (t) => {
  const result = await evidenceFixture(t, true);
  assert.equal(result.status, 'failed');
  assert.equal(result.steps.length, 1);
  assert.match(result.steps[0].error, /Synthetic/u);
  assert.doesNotMatch(result.steps[0].error, /Screenshot storage/u);
  assert.match(result.steps[0].screenshotError, /storage/u);
});

it('keeps speed metrics and verdict unchanged when only screenshot capture fails', async (t) => {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), 'speed-evidence-'));
  t.after(() => fs.rm(rootDir, { recursive: true, force: true }));
  const timing = { loadMs: 100, ttfbMs: 20, fcpMs: 80 };
  const page = { goto: async () => ({ status: () => 200 }), evaluate: async () => timing, screenshot: async () => { throw new Error('disk failure'); } };
  const result = await createLocalExecutor({ rootDir, chromium: { launch: async () => ({ newPage: async () => page, close: async () => {} }) } }).execute({ name: 'speed', type: 'speed', speedConfig: { url: 'https://fixture.invalid', runs: 1 } });
  assert.equal(result.status, 'passed');
  assert.equal(result.metrics.speed.successfulRuns, 1);
  assert.deepEqual(result.steps[0].metrics, timing);
  assert.equal(result.steps[0].screenshotStatus, 'failed');
});

it('preserves warnings and evidence failures through Jenkins results and UI log rows', () => {
  const log = { timestamp: '2026-12-11T10:00:00.000Z', level: 'warning', stepId: 's', message: '⚠️ Screenshot failed' };
  const result = jenkinsRunResult({ name: 'test', type: 'e2e', steps: [] }, { status: 'passed' }, {
    manifest: { steps: [{ stepId: 's', status: 'passed', screenshotStatus: 'failed', screenshotError: 'disk failure' }], logs: [log] }, warnings: ['download unavailable'],
  });
  assert.equal(result.steps[0].status, 'passed');
  assert.equal(result.steps[0].screenshotError, 'disk failure');
  assert.deepEqual(result.logs.map(l => l.level), ['warning', 'warning']);
  assert.deepEqual(buildLogRows(result.logs).map(l => l.level), ['warning', 'warning']);
  const live = parseLifecycleLogs('[2026-12-11T10:00:01Z] [2026-12-11T10:00:00Z] ⚠️ Screenshot failed');
  assert.equal(live[0].level, 'warning');
});

it('reports missing archived evidence without changing a passed run into a failure', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'archive-evidence-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const store = createMediaStore({ engine: 'filesystem', dataDir: dir, index: { ensureIndex() {} } });
  const result = await store.ingest('workspace', { status: 'passed', logs: [], steps: [{ stepId: 's', status: 'passed', screenshot: 'missing.png' }], artifacts: { screenshots: ['missing.png'], videos: [] } }, { rootDir: dir });
  assert.equal(result.status, 'passed');
  assert.equal(result.steps[0].status, 'passed');
  assert.equal(result.steps[0].screenshotStatus, 'failed');
  assert.equal(result.logs[0].level, 'warning');
});

it('blocks writes after a unique index failure and resumes after the index is repaired', async () => {
  let broken = true;
  let writes = 0;
  const target = {
    async createIndex() { if (broken) throw Object.assign(new Error('duplicate'), { code: 11000 }); },
    async findOne() { return { name: 'existing' }; },
    async insertOne() { writes++; },
  };
  const collection = createMongoCollection('Users', async () => ({ collection: () => target }));
  collection.ensureIndex({ username: 1 }, { unique: true });
  assert.deepEqual(await collection.findOne({}), { name: 'existing' });
  await assert.rejects(collection.insert({}), /Users\.username_1/u);
  await assert.rejects(collection.patch({}, {}), /Users\.username_1/u);
  assert.equal(writes, 0);
  broken = false;
  await collection.insert({});
  assert.equal(writes, 1);
});
