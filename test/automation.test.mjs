import assert from 'node:assert/strict';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

import { createApp } from '../server/server.js';
import { createCollections } from '../server/storage/collection.js';
import { createAutomationService, normalizeAutomation } from '../server/services/automation.js';

process.env.MONGODB_DISABLED = 'true';

async function queueFixture(context, names, run) {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'gts-github-queue-'));
  context.after(() => fs.rm(dataDir, { recursive: true, force: true }));
  const collections = createCollections({ engine: 'filesystem', dataDir });
  const scenarios = collections('Tests');
  for (const name of names) {
    await scenarios.insert({ workspaceId: 'w', name, createdAt: 'original', automation: normalizeAutomation({ branches: ['main'] }, 'u') });
  }
  const head = { sha: 'baseline' };
  const state = collections('Automation State');
  // A branch already watched before the queue upgrade must retain its baseline.
  await state.insert({ userId: 'u', repository: 'org/app', branch: 'main', sha: head.sha });
  const createWorker = () => createAutomationService({
    scenarios, state, github: { branchHead: async () => ({ ...head }) }, secretBox: { open: () => 'token' },
    accounts: { getUser: async () => ({ id: 'u', connections: { github: { repository: 'org/app' } } }), membership: async () => ({ role: 'owner' }) },
    workspaces: { forIdentity: () => ({ notifications: { add: async () => {} } }) },
    coordinator: { run: async (args) => { await run(args); return { status: 'passed', runId: 'result' }; } },
  });
  return { scenarios, head, createWorker };
}

describe('GitHub-triggered automation', () => {
  it('sanitizes automation settings', () => {
    const automation = normalizeAutomation({ branches: ['main', 'main', ' develop '], slack: { enabled: 1, videos: true } }, 'u1');
    assert.deepEqual([automation.enabled, automation.branches, automation.userId], [true, ['main', 'develop'], 'u1']);
    assert.deepEqual(automation.slack, { enabled: true, logs: false, screenshots: false, videos: true });
    assert.equal(normalizeAutomation({ branches: [] }, 'u1').enabled, false);
    assert.throws(() => normalizeAutomation({ branches: ['bad branch; rm'] }, 'u1'), /Dal adı/u);
  });

  it('rechecks waiting scenarios and uses the latest definition before running', async (context) => {
    let release, started;
    const hold = new Promise((resolve) => { release = resolve; });
    const running = new Promise((resolve) => { started = resolve; });
    const executed = [];
    const { scenarios, head, createWorker } = await queueFixture(context,
      ['first', 'disabled', 'deleted', 'other-branch', 'edited'], async ({ scenario }) => {
        executed.push([scenario.name, scenario.description]);
        if (scenario.name === 'first') { started(); await hold; }
      });
    head.sha = 'deploy';
    const worker = createWorker();
    const pass = worker.tick();
    await running;
    try {
      await scenarios.patch({ name: 'disabled' }, { 'automation.enabled': false });
      await scenarios.remove({ name: 'deleted' });
      await scenarios.patch({ name: 'other-branch' }, { 'automation.branches': ['develop'] });
      await scenarios.patch({ name: 'edited' }, { description: 'updated while waiting' });
      await worker.tick();
    } finally { release(); }
    await pass;
    assert.deepEqual(executed, [['first', undefined], ['edited', 'updated while waiting']]);
  });

  for (const code of ['RUN_LIMIT_REACHED', 'RUN_IN_PROGRESS']) {
    it(`retains only unstarted jobs across commits and restart after ${code}`, async (context) => {
      let busy = true;
      const completed = [];
      const attempts = [];
      const { head, createWorker } = await queueFixture(context, ['done', 'waiting'], async ({ scenario, trigger }) => {
        attempts.push([scenario.name, trigger.sha]);
        if (busy && scenario.name === 'waiting') throw Object.assign(new Error('busy'), { code });
        completed.push([scenario.name, trigger.sha]);
      });
      const worker = createWorker();
      head.sha = 'one';
      await worker.tick();
      assert.deepEqual(attempts, [['done', 'one'], ['waiting', 'one']]);
      head.sha = 'two';
      await worker.tick();
      assert.deepEqual(completed, [['done', 'one'], ['done', 'two']]);
      busy = false;
      await Promise.all([createWorker().tick(), createWorker().tick()]);
      await worker.tick();
      assert.deepEqual(completed.sort(), [['done', 'one'], ['done', 'two'], ['waiting', 'one'], ['waiting', 'two']]);
    });
  }

  it('runs the selected scenarios when a watched branch moves and reports to Slack', async (context) => {
    const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), 'gts-automation-'));
    const heads = { main: 'aaa1111', develop: 'ddd1111' };
    const executed = [];
    const shared = [];
    const app = createApp({
      rootDir,
      clientDir: null,
      appSecret: 'test-secret',
      runnerMode: 'local',
      jenkinsService: { configured: false },
      recorders: { forUser: () => ({ status: () => ({ running: false }) }), stopAll: async () => {} },
      executor: {
        async execute(scenario) {
          executed.push(scenario.name);
          return { scenario: scenario.name, type: 'e2e', executor: 'local', status: 'passed', startedAt: new Date().toISOString(), finishedAt: new Date().toISOString(), steps: [], logs: [{ timestamp: 't', level: 'info', message: 'ok' }], artifacts: { screenshots: [], videos: [] } };
        },
      },
      slack: {
        verify: async () => ({ teamName: 'T', botName: 'b', channelName: 'qa' }),
        shareRun: async (payload) => { shared.push(payload); return { ts: '1', channel: 'C1', files: payload.files.length }; },
      },
      github: {
        verify: async ({ repository }) => ({ repository, defaultBranch: 'main', login: 'octo' }),
        listBranches: async () => Object.keys(heads),
        branchHead: async ({ branch }) => ({ sha: heads[branch], message: 'deploy' }),
      },
    });
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    context.after(async () => {
      await new Promise((resolve) => server.close(resolve));
      await fs.rm(rootDir, { recursive: true, force: true });
    });
    const base = `http://127.0.0.1:${server.address().port}`;
    const call = async (method, url, body, token) => {
      const response = await fetch(base + url, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
      return { status: response.status, json: await response.json().catch(() => null) };
    };
    const { token } = (await call('POST', '/api/auth/register', { username: 'alice', password: 'correct-horse' })).json;
    const scenario = (name) => ({ name, type: 'e2e', steps: [{ testButton: 'Goto URL', selectedStep: 'https://app.test/' }] });
    for (const name of ['on-main', 'on-both', 'manual-only']) await call('POST', '/api/tests', scenario(name), token);

    assert.equal((await call('GET', '/api/account/connections/github/branches', null, token)).status, 409);
    const connected = await call('PUT', '/api/account/connections/github', { token: 'ghp_secret', repository: 'https://github.com/acme/shop.git' }, token);
    assert.deepEqual([connected.json.github.connected, connected.json.github.repository], [true, 'acme/shop']);
    assert.doesNotMatch(JSON.stringify(connected.json), /ghp_secret/u);
    assert.deepEqual((await call('GET', '/api/account/connections/github/branches', null, token)).json.branches, ['main', 'develop']);
    await call('PUT', '/api/account/connections/slack', { botToken: 'xoxb-valid', channelId: 'C0000001', autoNotify: 'all' }, token);

    await call('PUT', '/api/tests/on-main/automation', { branches: ['main'], slack: { enabled: true, logs: true } }, token);
    await call('PUT', '/api/tests/on-both/automation', { branches: ['main', 'develop'] }, token);
    assert.equal((await call('PUT', '/api/tests/missing/automation', { branches: ['main'] }, token)).status, 404);
    const listed = (await call('GET', '/api/tests', null, token)).json;
    assert.deepEqual(listed.map((test) => [test.name, test.automated]), [['manual-only', false], ['on-both', true], ['on-main', true]]);
    // Editing the scenario itself must keep its automation.
    await call('POST', '/api/tests', scenario('on-main'), token);
    assert.deepEqual((await call('GET', '/api/tests/on-main', null, token)).json.automation.branches, ['main']);

    const { automation } = app.locals.services;
    await automation.tick();
    assert.deepEqual(executed, [], 'the first sighting only records the branch head');
    await automation.tick();
    assert.deepEqual(executed, [], 'an unchanged branch runs nothing');

    heads.main = 'aaa2222';
    await automation.tick();
    assert.deepEqual(executed.sort(), ['on-both', 'on-main']);
    assert.equal(shared.length, 1);
    assert.deepEqual([shared[0].run.scenario, shared[0].files.map((file) => file.title)], ['on-main', ['Test logları']]);
    assert.match(shared[0].note, /acme\/shop.*main.*aaa2222/u);

    heads.develop = 'ddd2222';
    await automation.tick();
    assert.deepEqual(executed.sort(), ['on-both', 'on-both', 'on-main']);
    const runs = (await call('GET', '/api/runs?limit=10', null, token)).json;
    assert.deepEqual(runs[0].trigger.type, 'github');
    assert.equal(runs.length, 3);
    assert.equal(shared.length, 1, 'automated runs must not also send the per-run Slack notification');

    // Turning automation off stops further runs.
    await call('PUT', '/api/tests/on-both/automation', { branches: [] }, token);
    heads.develop = 'ddd3333';
    await automation.tick();
    assert.equal(executed.length, 3);

    // Watching develop again starts with a fresh first sighting, not an instant run on an old head.
    await call('PUT', '/api/tests/on-both/automation', { branches: ['develop'] }, token);
    heads.develop = 'ddd4444';
    await automation.tick();
    assert.equal(executed.length, 3, 'a re-added branch must not fire for a commit seen while it was unwatched');
    heads.develop = 'ddd5555';
    await automation.tick();
    assert.equal(executed.length, 4);
  });
});
