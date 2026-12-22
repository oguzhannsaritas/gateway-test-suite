import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { it } from 'node:test';
import { createFileCollection } from '../server/storage/collection.js';
import { lastTests } from '../server/services/stats.js';
import { createRunCoordinator } from '../server/services/runs.js';
import { createLocalExecutor } from '../server/services/executor.js';
import { createLiveRecordingStore } from '../server/services/scenario-store.js';
import { resolveAppSecret } from '../server/services/security.js';
import { applyStepPatch, mergeRecordedStep } from '../src/lib/step-editing.js';
import { normalizeLiveStep, recordedE2EStep } from '../src/lib/recorded-steps.js';

it('does not overwrite malformed or incorrectly shaped JSON collections', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'collection-corrupt-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'tests.json');
  const collection = createFileCollection(file);
  for (const [content, code] of [['[{"name":"saved"}', 'INVALID_JSON'], ['{"name":"saved"}', 'INVALID_COLLECTION']]) {
    await fs.writeFile(file, content);
    await assert.rejects(collection.insert({ name: 'new' }), { code });
    assert.equal(await fs.readFile(file, 'utf8'), content);
  }
  // A failed read must not poison the write queue after the data is repaired.
  await fs.writeFile(file, '[{"name":"saved"}]');
  await collection.insert({ name: 'new' });
  assert.deepEqual((await collection.find()).map((r) => r.name), ['saved', 'new']);
});

it('returns the requested 500 history entries instead of truncating at 100', () => {
  const history = Array.from({ length: 550 }, (_, i) => ({ runId: String(i), startedAt: new Date(i * 1000).toISOString() }));
  assert.equal(lastTests(history, 500).length, 500);
  assert.equal(lastTests(history, 500)[0].runId, '549');
  assert.equal(lastTests(history).length, 10);
});

it('preserves recorder edits across polling and discards locators for the previous target', () => {
  const incoming = { id: 'recorded-1', testButton: 'Fill Button', selectedStep: '#old', value: 'original', locatorCandidates: [{ selector: '#old' }] };
  const edits = { selectedStep: '#new', value: 'edited' };
  const changed = applyStepPatch(incoming, edits);
  assert.equal(changed.locatorCandidates, undefined);
  const refreshed = mergeRecordedStep(changed, incoming, edits);
  assert.equal(refreshed.selectedStep, '#new');
  assert.equal(refreshed.value, 'edited');
  assert.equal(refreshed.locatorCandidates, undefined);
  assert.deepEqual(applyStepPatch(incoming, { value: 'new text' }).locatorCandidates, incoming.locatorCandidates);
});

it('keeps navigation wait semantics through recorder normalization and saving', () => {
  const step = normalizeLiveStep({ id: 'nav', testButton: 'Goto URL', selectedStep: 'https://app.test/account', navigationMode: 'wait' });
  assert.equal(recordedE2EStep(step).navigationMode, 'wait');
  const changed = applyStepPatch(step, { selectedStep: 'https://app.test/another' });
  assert.equal(recordedE2EStep(changed).navigationMode, undefined);
});

it('honors notify:false and isolates notification callback failures from completed runs', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'notify-test-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const callbacks = [];
  const coordinator = createRunCoordinator({ defaultMode: 'local',
    executor: { execute: async () => ({ status: 'passed', steps: [], logs: [], artifacts: { screenshots: [], videos: [] } }) },
    jenkinsService: { configured: false },
    onFinished: ({ run }) => { callbacks.push(run.runId); throw new Error('notification unavailable'); },
  });
  const workspace = { workspaceId: 'ws', artifactRoot: dir, history: { add: async (r) => r }, media: { ingest: async (r) => r } };
  const input = { workspace, identity: { userId: 'u', user: { username: 'tester' } }, scenario: { name: 'test', type: 'e2e', steps: [] } };
  assert.equal((await coordinator.run({ ...input, notify: false })).status, 'passed');
  assert.equal(callbacks.length, 0);
  assert.equal((await coordinator.run(input)).status, 'passed');
  assert.equal(callbacks.length, 1);
  assert.equal(coordinator.snapshot('ws', 'test').status, 'passed');
});

it('uses actual elapsed time for load throughput and fails when no response was measurable', async (t) => {
  const saved = process.env.MAX_STRESS_REQUESTS;
  process.env.MAX_STRESS_REQUESTS = '1';
  t.after(() => { if (saved === undefined) delete process.env.MAX_STRESS_REQUESTS; else process.env.MAX_STRESS_REQUESTS = saved; });
  const scenario = { name: 'load', type: 'stress', stressConfig: { url: 'https://example.test', concurrency: 1, durationSec: 60 } };
  const result = await createLocalExecutor({ fetch: async () => { await new Promise((r) => setTimeout(r, 30)); return new Response(null); } }).execute(scenario);
  assert.equal(result.status, 'passed');
  assert.equal(result.metrics.stress.totalRequests, 1);
  assert.ok(result.metrics.stress.requestsPerSecond > 0.1, 'the configured 60s window must not replace the actual short duration');
  const failed = await createLocalExecutor({ fetch: async () => { throw new Error('connection failed'); } }).execute(scenario);
  assert.equal(failed.status, 'failed');
  assert.equal(failed.metrics.stress.p95Ms, null);
  assert.match(failed.steps[0].error, /No HTTP response/u);
});

it('keeps a run verdict when evidence or history storage fails', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'persist-fail-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const finished = [];
  const coordinator = createRunCoordinator({ defaultMode: 'local',
    executor: { execute: async () => ({ status: 'passed', steps: [{ stepId: 's1', status: 'passed', screenshot: 'shot.png' }], logs: [], artifacts: { screenshots: ['shot.png'], videos: [] } }) },
    jenkinsService: { configured: false },
    onFinished: ({ run }) => finished.push(run.runId),
  });
  const input = (workspace) => ({ workspace: { workspaceId: 'ws', artifactRoot: dir, ...workspace }, identity: { userId: 'u', user: { username: 'tester' } }, scenario: { name: 'stored', type: 'e2e', steps: [{ testButton: 'Click Button', selectedStep: '#a' }] } });
  const brokenMedia = await coordinator.run(input({ history: { add: async (r) => r }, media: { ingest: async () => { throw new Error('GridFS down'); } } }));
  assert.equal(brokenMedia.status, 'passed');
  assert.equal(brokenMedia.steps[0].screenshot, null);
  assert.ok(brokenMedia.logs.some((log) => /Kanıtlar arşivlenemedi/u.test(log.message)));
  const brokenHistory = await coordinator.run(input({ history: { add: async () => { throw new Error('Mongo down'); } }, media: { ingest: async (r) => r } }));
  assert.equal(brokenHistory.status, 'passed');
  assert.equal(brokenHistory.persisted, false);
  assert.equal(coordinator.snapshot('ws', 'stored').status, 'passed');
  assert.equal(finished.length, 1, 'an unsaved run is not shared to Slack');
});

it('enforces unique indexes and nested patches in the JSON engine like MongoDB', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'collection-unique-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const users = createFileCollection(path.join(dir, 'users.json'));
  users.ensureIndex({ username: 1 }, { unique: true });
  const results = await Promise.allSettled([users.insert({ id: '1', username: 'ali' }), users.insert({ id: '2', username: 'ali' })]);
  assert.deepEqual(results.map((result) => result.status), ['fulfilled', 'rejected']);
  assert.equal(results[1].reason.code, 11000);
  await users.patch({ id: '1' }, { 'connections.slack': { channelId: 'C1' } });
  await users.patch({ id: '1' }, { 'connections.github': { repository: 'acme/shop' } });
  assert.deepEqual((await users.findOne({ id: '1' })).connections, { slack: { channelId: 'C1' }, github: { repository: 'acme/shop' } });
  await users.insert({ id: '3', username: 'veli' });
  await assert.rejects(users.patch({ id: '3' }, { username: 'ali' }), { code: 11000 });
  await users.upsert({ id: '1' }, { id: '1', username: 'ali', displayName: 'Ali' });
  assert.equal((await users.find({ startedAt: { $gte: '2026' } })).length, 0);
});

it('removes live recorder steps one at a time so a parallel "clear all" removes them all', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'live-clear-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const store = createLiveRecordingStore({ liveRecordings: createFileCollection(path.join(dir, 'live.json')) });
  await store.writeLive(Array.from({ length: 6 }, (_, index) => ({ id: `s${index}`, testButton: 'Click Button', selectedStep: `#b${index}` })));
  await Promise.all(Array.from({ length: 6 }, (_, index) => store.removeLive({ id: `s${index}` })));
  assert.deepEqual(await store.readLive(), []);
});

it('never replaces an existing or unreadable encryption key file', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'app-secret-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const first = resolveAppSecret({ dataDir: dir, configured: '' });
  assert.equal(resolveAppSecret({ dataDir: dir, configured: '' }), first);
  await fs.writeFile(path.join(dir, 'app-secret.key'), '\n');
  assert.throws(() => resolveAppSecret({ dataDir: dir, configured: '' }), /boş/u);
  assert.equal((await fs.readFile(path.join(dir, 'app-secret.key'), 'utf8')).trim(), '');
});
