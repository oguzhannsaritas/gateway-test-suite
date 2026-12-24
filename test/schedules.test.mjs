import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { it } from 'node:test';
import { createCollections } from '../server/storage/collection.js';
import { createScheduleService, normalizeSchedule } from '../server/services/schedules.js';
import { createApp } from '../server/server.js';
import { listen, requestJson } from './helpers/http.mjs';

it('accepts every whole-hour interval from 1 through 24 and rejects invalid settings', () => {
  const now = new Date('2026-12-11T10:00:00Z');
  for (let hours = 1; hours <= 24; hours++) {
    const s = normalizeSchedule({ enabled: true, intervalHours: hours }, 'u', now);
    assert.equal(Date.parse(s.nextRunAt) - now.getTime(), hours * 3_600_000);
  }
  for (const intervalHours of [0, 25, -1, 1.5, 'bad']) assert.throws(() => normalizeSchedule({ enabled: true, intervalHours }, 'u', now));
  assert.throws(() => normalizeSchedule({ enabled: 'false' }, 'u', now));
  assert.equal(normalizeSchedule({ enabled: false, intervalHours: 24 }, 'u', now).nextRunAt, null);
});

async function fixture(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'schedules-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const collections = createCollections({ engine: 'filesystem', dataDir: dir });
  const scenarios = collections('Tests');
  const state = collections('Schedule State');
  let clock = new Date('2026-12-11T10:00:00Z');
  let role = 'owner', active = false, fail = false, busyOnce = false;
  const runs = [], notices = [];
  const deps = { scenarios, state, now: () => clock, log() {},
    accounts: { getUser: async () => ({ id: 'u' }), membership: async () => ({ role }) },
    workspaces: { forIdentity: () => ({ notifications: { add: async (n) => notices.push(n) } }) },
    coordinator: { snapshot: () => ({ active }), run: async (args) => {
      if (busyOnce) { busyOnce = false; throw Object.assign(new Error('Bu test zaten çalışıyor.'), { code: 'RUN_IN_PROGRESS' }); }
      runs.push(args); if (fail) throw new Error('unavailable'); return { runId: 'run', status: 'passed' };
    } },
  };
  const saved = { name: 'api', type: 'backend', workspaceId: 'w', notify: { enabled: true, when: 'all', userId: 'u' }, backendConfig: { environment: 'env' }, schedule: normalizeSchedule({ enabled: true, intervalHours: 3 }, 'u', clock) };
  await scenarios.insert(saved);
  return { deps, saved, scenarios, runs, notices, service: createScheduleService(deps),
    time: (iso) => { clock = new Date(iso); }, role: (r) => { role = r; }, active: (v) => { active = v; }, fail: () => { fail = true; }, busyOnce: () => { busyOnce = true; } };
}

it('runs without GitHub, preserves the saved environment, and does not repeat after restart', async (t) => {
  const f = await fixture(t);
  await f.service.tick(); assert.equal(f.runs.length, 0);
  f.time('2026-12-11T13:00:00Z');
  await Promise.all([f.service.tick(), f.service.tick()]);
  assert.equal(f.runs.length, 1);
  assert.equal(f.runs[0].trigger.type, 'schedule');
  assert.equal(f.runs[0].scenario.backendConfig.environment, 'env');
  assert.equal(f.notices.length, 1);
  await createScheduleService(f.deps).tick(); assert.equal(f.runs.length, 1);
  f.time('2026-12-11T16:00:00Z');
  await f.service.tick(); assert.equal(f.runs.length, 2);
  f.time('2026-12-12T16:00:00Z');
  await f.service.tick(); assert.equal(f.runs.length, 3, 'missed slots must not cause a request burst');
  await f.service.tick(); assert.equal(f.runs.length, 3);
});

it('respects disabled schedules, access revocation, and an already-running test', async (t) => {
  const f = await fixture(t); f.time('2026-12-11T13:00:00Z');
  f.role('visitor'); await f.service.tick(); assert.equal(f.runs.length, 0);
  f.role('owner'); f.active(true); await f.service.tick(); assert.equal(f.runs.length, 0);
  f.active(false); await f.service.tick(); assert.equal(f.runs.length, 1);
  await f.scenarios.patch({ name: 'api' }, { schedule: { ...f.saved.schedule, enabled: false } });
  f.time('2026-12-12T16:00:00Z'); await f.service.tick(); assert.equal(f.runs.length, 1);
});

it('does not resubmit uncertain failures and resets the clock when settings change', async (t) => {
  const f = await fixture(t); f.time('2026-12-11T13:00:00Z'); f.fail();
  await f.service.tick(); await f.service.tick(); assert.equal(f.runs.length, 1);
  assert.equal(f.notices[0].type, 'error');
  await f.scenarios.patch({ name: 'api' }, { schedule: normalizeSchedule({ enabled: true, intervalHours: 24 }, 'u', new Date('2026-12-11T13:00:00Z')) });
  f.time('2026-12-12T12:59:59Z'); await f.service.tick(); assert.equal(f.runs.length, 1);
  f.time('2026-12-12T13:00:00Z'); await f.service.tick(); assert.equal(f.runs.length, 2);
});

it('saves schedules through a scoped API and preserves them when editing the test', async (t) => {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), 'schedule-api-'));
  const app = createApp({ rootDir, clientDir: null, appSecret: 'test', runnerMode: 'local', jenkinsService: { configured: false } });
  const server = await listen(app);
  t.after(async () => { await server.close(); await app.locals.close(); await fs.rm(rootDir, { recursive: true, force: true }); });
  const call = (url, method, body, token) => requestJson(server.baseUrl, url, { method, body, headers: token ? { authorization: `Bearer ${token}` } : {} });
  const alice = (await call('/api/auth/register', 'POST', { username: 'alice', password: 'correct-horse' })).json;
  const bob = (await call('/api/auth/register', 'POST', { username: 'bob', password: 'correct-horse' })).json;
  const definition = { name: 'api', type: 'backend', backendConfig: { requests: [{ name: 'health', url: `${server.baseUrl}/health` }] } };
  assert.equal((await call('/api/tests', 'POST', definition, alice.token)).response.status, 201);
  const saved = await call('/api/tests/api/schedule', 'PUT', { enabled: true, intervalHours: 24 }, alice.token);
  assert.equal(saved.response.status, 200);
  assert.equal(saved.json.schedule.intervalHours, 24);
  assert.equal((await call('/api/tests/api/schedule', 'PUT', { enabled: true, intervalHours: 2 }, bob.token)).response.status, 404);
  assert.equal((await call('/api/tests/api/schedule', 'PUT', { enabled: true, intervalHours: 25 }, alice.token)).response.status, 400);
  await call('/api/tests', 'POST', { ...definition, schedule: { enabled: false } }, alice.token);
  const fetched = await call('/api/tests/api', 'GET', undefined, alice.token);
  assert.deepEqual(fetched.json.schedule, saved.json.schedule);
  const list = await call('/api/tests?scope=backend', 'GET', undefined, alice.token);
  assert.equal(list.json[0].schedule.enabled, true);
  const workspace = app.locals.services.workspaces.forIdentity({ workspaceId: alice.workspace.id, userId: alice.user.id });
  const due = { ...saved.json.schedule, nextRunAt: '2000-01-01T00:00:00.000Z' };
  await workspace.scenarios.setSchedule('api', due);
  await app.locals.services.schedules.tick();
  const history = await workspace.history.list();
  assert.equal(history.length, 1);
  assert.equal(history[0].status, 'passed');
  assert.equal(history[0].trigger.type, 'schedule');
  await app.locals.services.schedules.tick();
  assert.equal((await workspace.history.list()).length, 1);

  await call('/api/tests/api/schedule', 'PUT', { enabled: false, intervalHours: 24 }, alice.token);
  assert.equal((await call('/api/tests/api', 'GET', undefined, alice.token)).json.schedule.enabled, false);
  const invite = (await call('/api/account/invites', 'POST', { username: 'bob', role: 'visitor' }, alice.token)).json;
  await call('/api/account/invitations/accept', 'POST', { code: invite.code }, bob.token);
  assert.equal((await call('/api/tests/api/schedule', 'PUT', { enabled: true, intervalHours: 1 }, bob.token)).response.status, 403);
});

it('gives the slot back when the run could not start, and does not hold the lock while a run works', async (t) => {
  const f = await fixture(t); f.time('2026-12-11T13:00:00Z');
  f.busyOnce();
  await f.service.tick();
  assert.equal(f.runs.length, 0);
  assert.equal(f.notices.length, 0, 'a test that was already running is retried, not reported as failed');
  await f.service.tick();
  assert.equal(f.runs.length, 1, 'the slot was handed back and retried on the next pass');

  let release;
  const slow = createScheduleService({ ...f.deps, coordinator: { snapshot: () => ({ active: false }), run: () => new Promise((resolve) => { release = () => resolve({ runId: 'slow', status: 'passed' }); }) } });
  await f.scenarios.insert({ ...f.saved, name: 'other', schedule: normalizeSchedule({ enabled: true, intervalHours: 1 }, 'u', new Date('2026-12-11T12:00:00Z')) });
  const first = slow.tick();
  await new Promise((resolve) => setTimeout(resolve, 50));
  // The first pass is still waiting on its run, yet a second pass is not locked out.
  let secondDone = false;
  await Promise.race([slow.tick().then(() => { secondDone = true; }), new Promise((resolve) => setTimeout(resolve, 500))]);
  assert.equal(secondDone, true);
  release();
  await first;
});
