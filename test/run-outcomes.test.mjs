import assert from 'node:assert/strict';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

import { createApp } from '../server/server.js';
import { createAutomationService, normalizeAutomation } from '../server/services/automation.js';
import { createGitHubService } from '../server/services/github.js';
import { createRunAnnouncer, normalizeNotify, notifyOf } from '../server/services/run-announcer.js';
import { compareRun } from '../server/services/run-comparison.js';
import { jenkinsRunResult } from '../server/services/jenkins-result.js';
import { createRunSharing } from '../server/services/run-sharing.js';
import { runSummaryBlocks } from '../server/services/slack.js';
import { createRunCoordinator } from '../server/services/runs.js';
import { createCollections } from '../server/storage/collection.js';

process.env.MONGODB_DISABLED = 'true';

const e2e = (name) => ({ name, type: 'e2e', steps: [{ testButton: 'Goto URL', selectedStep: 'https://app.test/' }] });

describe('runs that never produced a verdict', () => {
  const identity = { userId: 'u', user: { username: 'alice' } };
  const setup = (failure) => {
    const history = [];
    const finished = [];
    const coordinator = createRunCoordinator({
      defaultMode: 'jenkins',
      executor: {},
      jenkinsService: {
        configured: true,
        run: async ({ onAssigned }) => { onAssigned({ buildId: 66, buildUrl: 'http://jenkins.test/66/' }); throw failure; },
      },
      onFinished: (item) => finished.push(item.run),
    });
    const workspace = { workspaceId: 'w', artifactRoot: path.join(os.tmpdir(), 'gts-none'), history: { add: async (run) => { history.push(run); return run; } } };
    return { coordinator, workspace, history, finished };
  };

  it('are stored with their reason, build and trigger, and still reject', async () => {
    const f = setup(new Error('Jenkins ile bağlantı kurulamadı.'));
    const trigger = { type: 'github', branch: 'main' };
    const error = await f.coordinator.run({ workspace: f.workspace, identity, scenario: e2e('broken'), trigger }).catch((reason) => reason);
    assert.match(error.message, /bağlantı kurulamadı/u);
    const [run] = f.history;
    assert.deepEqual([run.status, run.scenario, run.jenkinsBuildId, run.trigger, run.startedBy], ['error', 'broken', 66, trigger, 'alice']);
    assert.equal(run.error, 'Jenkins ile bağlantı kurulamadı.');
    assert.equal(error.run, run);
    assert.equal(Object.keys(error).includes('run'), false, 'logging the error must not print the record');
    assert.equal(f.coordinator.snapshot('w', 'broken').active, false);
    await new Promise(setImmediate);
    assert.equal(f.finished.length, 1);
  });

  it('do not reach the account-wide preference for automatic runs, and never leak a password', async () => {
    const f = setup(new Error('connect failed password=hunter2secret'));
    await f.coordinator.run({ workspace: f.workspace, identity, scenario: e2e('broken'), notify: false }).catch(() => {});
    await new Promise(setImmediate);
    assert.equal(f.finished.length, 0);
    assert.doesNotMatch(JSON.stringify(f.history), /hunter2secret/u);
  });

  it('a Jenkins build that died before the engine wrote results is not a failed test', () => {
    const scenario = e2e('ui');
    assert.equal(jenkinsRunResult(scenario, { status: 'failed' }).status, 'error');
    assert.equal(jenkinsRunResult(scenario, { status: 'failed' }, { manifest: { status: 'failed', steps: [] } }).status, 'failed');
  });

  it('count as a problem for the "only failures" preference and say so in Slack', async () => {
    const sent = [];
    const sharing = createRunSharing({
      accounts: { getConnections: async () => ({ slack: { token: 't', channelId: 'C', autoNotify: 'failed' } }) },
      secretBox: { open: (value) => value },
      slack: { shareRun: async (payload) => { sent.push(payload); return { files: 0 }; } },
    });
    const base = { scenario: 'x', startedAt: new Date().toISOString(), steps: [], logs: [] };
    for (const status of ['passed', 'failed', 'error']) {
      await sharing.notifyAfterRun({ identity: { userId: 'u', user: {} }, workspace: {}, run: { ...base, status } });
    }
    assert.deepEqual(sent.map((item) => item.run.status), ['failed', 'error']);
    const text = JSON.stringify(runSummaryBlocks({ ...base, status: 'error', error: 'agent bozuk' }));
    assert.match(text, /Çalıştırılamadı/u);
    assert.match(text, /agent bozuk/u);
    assert.doesNotMatch(text, /Başarısız/u);
  });
});

describe('per-test automatic news', () => {
  const setup = ({ role = 'owner', slackFails = false } = {}) => {
    const notices = [];
    const shared = [];
    const announce = createRunAnnouncer({
      log() {},
      accounts: { getUser: async (id) => ({ id, displayName: id }), membership: async () => (role ? { role } : null) },
      sharing: { share: async (payload) => { if (slackFails) throw new Error('kanal yok'); shared.push(payload); } },
    });
    const workspace = { notifications: { add: async (item) => notices.push(item) } };
    const send = (scenario, status) => announce({ workspace, workspaceId: 'w', scenario: { name: 'api', ...scenario }, run: { status, runId: 'r', error: 'neden' }, kind: 'Zamanlanmış', reason: '3 saatte bir' });
    return { send, notices, shared };
  };
  const notify = (extra) => ({ notify: normalizeNotify({ enabled: true, ...extra }, 'u') });

  it('is silent unless the test asked for it', async () => {
    const f = setup();
    await f.send({}, 'failed');
    await f.send({ notify: normalizeNotify({ enabled: false, slack: { enabled: true } }, 'u') }, 'failed');
    assert.deepEqual([f.notices.length, f.shared.length], [0, 0]);
  });

  it('tells about every outcome, or only about problems', async () => {
    const all = setup();
    for (const status of ['passed', 'failed', 'error']) await all.send(notify(), status);
    assert.deepEqual(all.notices.map((item) => item.title), ['Zamanlanmış test başarılı', 'Zamanlanmış test başarısız', 'Zamanlanmış test çalıştırılamadı']);
    assert.match(all.notices[2].message, /neden/u);
    const problems = setup();
    for (const status of ['passed', 'failed', 'error']) await problems.send(notify({ when: 'problem' }), status);
    assert.deepEqual(problems.notices.map((item) => item.title), ['Zamanlanmış test başarısız', 'Zamanlanmış test çalıştırılamadı']);
  });

  it('uses the Slack of the member who chose it, only while they may write here', async () => {
    const f = setup();
    await f.send(notify({ slack: { enabled: true, logs: true } }), 'failed');
    assert.equal(f.shared[0].identity.userId, 'u');
    assert.deepEqual(f.shared[0].include, { summary: true, logs: true, screenshots: false, videos: false });
    for (const role of ['visitor', null]) {
      const removed = setup({ role });
      await removed.send(notify({ slack: { enabled: true } }), 'failed');
      assert.deepEqual([removed.notices.length, removed.shared.length], [1, 0]);
    }
  });

  it('reports an undelivered Slack message in the panel', async () => {
    const f = setup({ slackFails: true });
    await f.send(notify({ slack: { enabled: true } }), 'passed');
    assert.equal(f.notices[1].title, 'Slack mesajı gönderilemedi');
  });

  it('keeps older tests that already sent GitHub results to Slack, until they choose', () => {
    const automation = normalizeAutomation({ branches: ['main'], slack: { enabled: true, logs: true } }, 'u');
    assert.deepEqual([notifyOf({ automation }).enabled, notifyOf({ automation }).slack.logs], [true, true]);
    assert.equal(notifyOf({ automation, notify: normalizeNotify({ enabled: false }, 'u') }).enabled, false);
    assert.equal(notifyOf({}).enabled, false);
    assert.throws(() => normalizeNotify({ enabled: 'yes' }, 'u'));
    assert.throws(() => normalizeNotify({ enabled: true, when: 'never' }, 'u'));
  });
});

describe('comparison with previous runs', () => {
  let clock = Date.parse('2026-12-01T10:00:00Z');
  const run = (steps, extra = {}) => {
    clock += 3_600_000;
    return {
      runId: `r${clock}`, scenario: 'api', status: steps.some((step) => step.status === 'failed') ? 'failed' : 'passed',
      startedAt: new Date(clock).toISOString(), finishedAt: new Date(clock + steps.reduce((sum, step) => sum + step.durationMs, 0)).toISOString(), steps, ...extra,
    };
  };
  const step = (name, durationMs, status = 'passed') => ({ stepId: Math.random().toString(), testButton: 'Script testi', name, durationMs, status });

  it('flags broken, fixed, new, removed and slower steps by name', () => {
    const history = [
      run([step('liste', 1000), step('detay', 200), step('sil', 100, 'failed'), step('eski', 50)]),
      run([step('liste', 1000), step('detay', 200), step('sil', 100, 'failed'), step('eski', 50)]),
    ];
    const current = run([step('yeni', 10), step('liste', 2000), step('detay', 90, 'failed'), step('sil', 100)]);
    const result = compareRun(current, history);
    const byName = Object.fromEntries(result.steps.map((item) => [item.name, item]));
    assert.deepEqual([byName.yeni.change, byName.detay.change, byName.sil.change], ['new', 'broken', 'fixed']);
    assert.deepEqual([byName.liste.averageMs, byName.liste.changePct, byName.liste.trend], [1000, 100, 'worse']);
    assert.equal(byName.detay.trend, null, 'a failed step has no meaningful speed');
    assert.deepEqual(result.removed, ['eski']);
    assert.equal(result.previous.runId, history[1].runId);
    assert.deepEqual(result.history.map((item) => item.runId), [...history, current].map((item) => item.runId));
  });

  it('ignores small changes, other environments, later runs and runs that never started', () => {
    const staging = { environment: { id: 'staging' } };
    const history = [
      run([step('a', 100)], staging),
      run([step('a', 9000)], { environment: { id: 'prod' } }),
      run([], { ...staging, status: 'error' }),
    ];
    const current = run([step('a', 180)], staging);
    const later = run([step('a', 5000)], staging);
    const result = compareRun(current, [...history, later]);
    assert.equal(result.history.length, 2);
    assert.deepEqual([result.steps[0].averageMs, result.steps[0].trend], [100, 'same']);
  });

  it('compares load and speed measurements in the right direction', () => {
    const load = (p95Ms, requestsPerSecond, errorRatePct) => ({ ...step('yük', 20_000), metrics: { p95Ms, requestsPerSecond, errorRatePct } });
    const history = [run([load(400, 20, 0)]), run([load(600, 20, 0)])];
    const metrics = Object.fromEntries(compareRun(run([load(1000, 40, 3)]), history).metrics.map((item) => [item.key, item]));
    assert.deepEqual([metrics.p95Ms.average, metrics.p95Ms.trend], [500, 'worse']);
    assert.equal(metrics.requestsPerSecond.trend, 'better');
    assert.equal(metrics.errorRatePct.trend, 'worse');
    assert.equal(metrics.loadMs, undefined);
  });

  it('has nothing to say about a first run or one that never started', () => {
    const first = compareRun(run([step('a', 100)]), []);
    assert.deepEqual([first.previous, first.steps[0].change, first.steps[0].trend], [null, null, null]);
    const broken = compareRun(run([], { status: 'error' }), [run([step('a', 1)])]);
    assert.deepEqual([broken.steps, broken.duration.value], [[], null]);
  });
});

describe('GitHub Actions trigger', () => {
  it('requires a workflow and keeps the commit trigger as the default', () => {
    assert.throws(() => normalizeAutomation({ branches: ['main'], trigger: 'actions' }, 'u'), /iş akışını seç/u);
    assert.throws(() => normalizeAutomation({ branches: ['main'], trigger: 'cron' }, 'u'));
    assert.deepEqual(normalizeAutomation({ branches: ['main'], trigger: 'actions', workflow: { id: 5, name: 'Deploy' } }, 'u').workflow, { id: 5, name: 'Deploy' });
    assert.equal(normalizeAutomation({ branches: ['main'] }, 'u').trigger, 'push');
  });

  it('runs only the tests that chose the workflow, once per successful workflow run', async (t) => {
    const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'gts-actions-'));
    t.after(() => fs.rm(dataDir, { recursive: true, force: true }));
    const collections = createCollections({ engine: 'filesystem', dataDir });
    const scenarios = collections('Tests');
    const add = (name, automation) => scenarios.insert({ workspaceId: 'w', name, createdAt: 'x', automation: normalizeAutomation(automation, 'u'), notify: normalizeNotify({ enabled: true }, 'u') });
    await add('after-deploy', { branches: ['develop'], trigger: 'actions', workflow: { id: 5, name: 'Deploy' } });
    await add('other-workflow', { branches: ['develop'], trigger: 'actions', workflow: { id: 6, name: 'Lint' } });
    await add('on-commit', { branches: ['develop'] });
    await scenarios.insert({ workspaceId: 'w', name: 'not-chosen', createdAt: 'x' });
    let commit = 'c1';
    const latest = { 5: null, 6: { cursor: '60:1', sha: 'c1', message: '' } };
    const ran = [];
    const notices = [];
    const service = createAutomationService({
      scenarios, state: collections('Automation State'), log() {},
      github: { branchHead: async () => ({ sha: commit, message: 'm' }), latestWorkflowRun: async ({ workflowId, branch }) => { assert.equal(branch, 'develop'); return latest[workflowId]; } },
      secretBox: { open: () => 'token' },
      accounts: { getUser: async () => ({ id: 'u', connections: { github: { repository: 'org/app' } } }), membership: async () => ({ role: 'owner' }) },
      workspaces: { forIdentity: () => ({ notifications: { add: async (item) => notices.push(item) } }) },
      coordinator: { run: async ({ scenario, trigger }) => {
        ran.push([scenario.name, trigger.workflow?.name || null]);
        if (scenario.name === 'after-deploy') throw new Error('Jenkins kapalı');
        return { status: 'passed', runId: 'r' };
      } },
    });
    await service.tick();
    assert.deepEqual(ran, [], 'the first look only records where things stand');
    commit = 'c2';
    await service.tick();
    assert.deepEqual(ran.splice(0), [['on-commit', null]], 'a commit alone does not start workflow tests');
    latest[5] = { cursor: '50:1', sha: 'c2abcdef', message: 'deploy' };
    await service.tick();
    await service.tick();
    assert.deepEqual(ran.splice(0), [['after-deploy', 'Deploy']]);
    const notice = notices.find((item) => item.title === 'Otomatik test çalıştırılamadı');
    assert.match(notice.message, /Deploy \(develop\) tamamlandı · Jenkins kapalı/u, 'an automatic run that cannot start is no longer silent');
    latest[5] = { ...latest[5], cursor: '50:2' };
    await service.tick();
    assert.equal(ran.length, 1, 're-running the workflow counts as a new success');
  });

  it('asks GitHub for the newest successful run of that workflow and branch', async () => {
    const urls = [];
    const answers = [{ workflow_runs: [{ id: 9, run_attempt: 2, head_sha: 'abc', head_commit: { message: 'fix\n\nbody' } }] }, { workflow_runs: [] }, { workflows: [{ id: 1, name: 'Deploy', path: 'd.yml', state: 'active' }, { id: 2, name: 'Old', state: 'disabled_manually' }] }];
    const github = createGitHubService({ fetch: async (url) => { urls.push(url); return { ok: true, json: async () => answers.shift() }; } });
    const target = { token: 't', repository: 'org/app', branch: 'feature/x', workflowId: 5 };
    assert.deepEqual(await github.latestWorkflowRun(target), { cursor: '9:2', sha: 'abc', message: 'fix' });
    assert.match(urls[0], /\/repos\/org\/app\/actions\/workflows\/5\/runs\?branch=feature%2Fx&status=success&per_page=1$/u);
    assert.equal(await github.latestWorkflowRun(target), null);
    assert.deepEqual((await github.listWorkflows(target)).map((item) => item.name), ['Deploy']);
    const denied = createGitHubService({ fetch: async () => ({ ok: false, status: 403 }) });
    await assert.rejects(denied.listWorkflows(target), /Actions: Read-only/u);
    await assert.rejects(denied.branchHead(target), /bu depoya erişemiyor/u);
  });
});

it('serves the notify choice, workflows, comparison and unstarted runs over the API', async (t) => {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), 'gts-outcomes-'));
  let failure = null;
  const app = createApp({
    rootDir, clientDir: null, appSecret: 'test-secret', runnerMode: 'local', jenkinsService: { configured: false },
    recorders: { forUser: () => ({ status: () => ({ running: false }) }), stopAll: async () => {} },
    executor: { async execute(scenario) {
      if (failure) throw failure;
      const startedAt = new Date().toISOString();
      return { scenario: scenario.name, type: 'e2e', executor: 'local', status: 'passed', startedAt, finishedAt: startedAt, steps: [{ stepId: '1', testButton: 'Goto URL', selectedStep: 'https://app.test/', status: 'passed', durationMs: 5 }], logs: [], artifacts: { screenshots: [], videos: [] } };
    } },
    github: { verify: async ({ repository }) => ({ repository }), listWorkflows: async () => [{ id: 5, name: 'Deploy', path: 'd.yml' }] },
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => { await new Promise((resolve) => server.close(resolve)); await fs.rm(rootDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); });
  let token;
  const call = async (method, url, body) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}${url}`, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: response.status, json: await response.json().catch(() => null) };
  };
  token = (await call('POST', '/api/auth/register', { username: 'alice', password: 'correct-horse' })).json.token;
  await call('POST', '/api/tests', { ...e2e('ui'), notify: { enabled: true } });
  const listed = async () => (await call('GET', '/api/tests')).json[0].notify;
  assert.equal((await listed()).enabled, false, 'a plain save cannot switch it on');
  assert.equal((await call('PUT', '/api/tests/ui/notify', { enabled: true, when: 'problem' })).status, 200);
  await call('POST', '/api/tests', e2e('ui'));
  assert.deepEqual([(await listed()).enabled, (await listed()).when], [true, 'problem'], 'editing the test keeps the choice');
  assert.equal((await call('PUT', '/api/tests/ui/notify', { enabled: 1 })).status, 400);

  assert.equal((await call('GET', '/api/account/connections/github/workflows')).status, 409);
  await call('PUT', '/api/account/connections/github', { token: 'ghp_x', repository: 'org/app' });
  assert.equal((await call('GET', '/api/account/connections/github/workflows')).json.workflows[0].name, 'Deploy');

  const first = (await call('POST', '/api/runs', { name: 'ui' })).json;
  await new Promise((resolve) => setTimeout(resolve, 5));
  const second = (await call('POST', '/api/runs', { name: 'ui' })).json;
  const comparison = (await call('GET', `/api/runs/${second.runId}/compare`)).json;
  assert.deepEqual([comparison.previous.runId, comparison.history.length, comparison.steps[0].averageMs], [first.runId, 2, 5]);
  assert.equal((await call('GET', '/api/runs/nope/compare')).status, 404);

  failure = new Error('Tarayıcı açılamadı');
  assert.equal((await call('POST', '/api/runs', { name: 'ui' })).status, 500);
  const [latest] = (await call('GET', '/api/runs')).json;
  assert.deepEqual([latest.status, latest.error], ['error', 'Tarayıcı açılamadı']);
  const notice = (await call('GET', '/api/notifications')).json.find((item) => item.title === 'Test çalıştırılamadı');
  assert.equal(notice.runId, latest.runId);
});
