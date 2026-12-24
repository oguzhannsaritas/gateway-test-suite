import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { createRunCoordinator } from '../server/services/runs.js';

import { createJenkinsService } from '../server/services/jenkins.js';

const scenario = (name) => ({ name, type: 'e2e', steps: [{ id: 's', testButton: 'Goto URL', selectedStep: 'https://app.test/' }] });
const workspace = (id = 'ws') => ({
  workspaceId: id,
  artifactRoot: '/tmp/gts-capacity',
  media: { ingest: async (result) => result },
  history: { add: async (result) => result },
});
const identity = (name) => ({ userId: name, user: { username: name } });
const tick = () => new Promise((resolve) => setImmediate(resolve));

/** Engine whose runs finish only when the test says so. */
function gatedExecutor() {
  const gates = new Map();
  let running = 0;
  let peak = 0;
  return {
    get peak() { return peak; },
    finish: (name) => gates.get(name)?.(),
    started: (name) => gates.has(name),
    async execute(input) {
      running += 1;
      peak = Math.max(peak, running);
      await new Promise((resolve) => gates.set(input.name, resolve));
      running -= 1;
      return { scenario: input.name, status: 'passed', startedAt: 'a', finishedAt: 'b', steps: [], logs: [], artifacts: { screenshots: [], videos: [] } };
    },
  };
}

describe('run capacity', () => {
  it('runs at most maxLocalRuns browsers and queues the rest in arrival order', async () => {
    const executor = gatedExecutor();
    const coordinator = createRunCoordinator({ executor, jenkinsService: { configured: false }, maxLocalRuns: 2, maxRunsPerUser: 10 });
    const names = ['a', 'b', 'c', 'd'];
    const runs = names.map((name) => coordinator.run({ workspace: workspace(), identity: identity(`user-${name}`), scenario: scenario(name), mode: 'local' }));
    await tick();

    const state = (name) => coordinator.snapshot('ws', name);
    assert.deepEqual(names.map((name) => state(name).phase), ['running', 'running', 'queued', 'queued']);
    assert.deepEqual([state('c').queuePosition, state('d').queuePosition], [0, 1]);
    assert.equal(executor.started('c'), false);

    executor.finish('a');
    await runs[0];
    await tick();
    assert.equal(state('c').phase, 'running');
    assert.deepEqual([state('d').phase, state('d').queuePosition], ['queued', 0]);

    for (const name of ['b', 'c']) executor.finish(name);
    await tick();
    executor.finish('d');
    const results = await Promise.all(runs);
    assert.deepEqual(results.map((result) => result.status), ['passed', 'passed', 'passed', 'passed']);
    assert.equal(executor.peak, 2);
    assert.equal(coordinator.activeCount('ws'), 0);
  });

  it('limits how many runs one user may hold at a time without affecting others', async () => {
    const executor = gatedExecutor();
    const coordinator = createRunCoordinator({ executor, jenkinsService: { configured: false }, maxLocalRuns: 10, maxRunsPerUser: 2 });
    const start = (user, name) => coordinator.run({ workspace: workspace(), identity: identity(user), scenario: scenario(name), mode: 'local' });
    const first = start('alice', 'a1');
    const second = start('alice', 'a2');
    await assert.rejects(start('alice', 'a3'), { statusCode: 429, code: 'RUN_LIMIT_REACHED' });
    const other = start('bob', 'b1');
    await assert.rejects(start('bob', 'b1'), { statusCode: 409, code: 'RUN_IN_PROGRESS' });
    await tick();
    assert.equal(executor.started('a2'), false);
    assert.equal(coordinator.snapshot('ws', 'a2').phase, 'queued');
    assert.equal(executor.started('b1'), true);

    executor.finish('a1');
    await first;
    const third = start('alice', 'a3');
    await tick();
    assert.equal(executor.started('a2'), true);
    assert.equal(executor.started('a3'), false);
    executor.finish('a2');
    await second;
    await tick();
    executor.finish('a3');
    executor.finish('b1');
    await Promise.all([third, other]);
  });

  it('shares one slot between drafts and saved runs and releases it on failure', async () => {
    const executor = gatedExecutor();
    const coordinator = createRunCoordinator({ executor, defaultMode: 'local', jenkinsService: { configured: false } });
    const ws = { ...workspace(), environments: { resolve: async () => { throw new Error('missing environment'); } } };
    const start = (name, trigger) => coordinator.run({ workspace: ws, identity: identity('alice'), scenario: scenario(name), trigger });
    const first = start('first');
    const draft = coordinator.tryBackend({ workspace: ws, identity: identity('alice'), scenario: scenario('draft') });
    const draftError = assert.rejects(draft, /missing environment/u);
    const last = start('last');
    for (const type of ['schedule', 'github']) {
      await assert.rejects(start('automatic', { type }), { code: 'RUN_LIMIT_REACHED' });
    }
    assert.equal(coordinator.snapshot('ws', 'last').queuePosition, 1);
    await tick();
    assert.equal(executor.started('last'), false);
    executor.finish('first');
    await Promise.all([first, draftError]);
    await tick();
    assert.equal(executor.started('last'), true);
    executor.finish('last');
    await last;
    assert.equal(executor.peak, 1);
  });

  it('only falls back locally after a definite Jenkins rejection', async () => {
    for (const status of [403, 502]) {
      let localRuns = 0, posts = 0;
      const jenkinsService = createJenkinsService({
        buildUrl: 'http://ci.test/job/x/buildWithParameters', lastBuildUrl: 'http://ci.test/job/x/lastBuild/api/json',
        maxAttempts: 1, http: {
          async post() { posts++; throw Object.assign(new Error('trigger failed'), { response: { status } }); },
          async get() { return { data: { number: 1, builds: [] } }; },
        },
      });
      const executor = { async execute() { localRuns++; return { status: 'passed', logs: [], steps: [] }; } };
      const coordinator = createRunCoordinator({ executor, jenkinsService });
      const pending = coordinator.run({ workspace: workspace(), identity: identity('alice'), scenario: scenario('retry') });
      if (status === 403) assert.equal((await pending).status, 'passed');
      else await assert.rejects(pending, { code: 'JENKINS_TRIGGER_UNCERTAIN' });
      assert.equal(posts, 1);
      assert.equal(localRuns, status === 403 ? 1 : 0);
    }
  });

  it('shows a Jenkins-queued run as queued until Jenkins assigns a build', async () => {
    const events = {};
    const jenkinsService = {
      configured: true,
      run: ({ onQueued, onAssigned }) => new Promise((resolve, reject) => {
        events.queue = onQueued;
        events.assign = onAssigned;
        events.fail = reject;
        void resolve;
      }),
    };
    const coordinator = createRunCoordinator({ executor: gatedExecutor(), jenkinsService, maxRunsPerUser: 5 });
    const pending = coordinator.run({ workspace: workspace(), identity: identity('alice'), scenario: scenario('queued'), mode: 'jenkins' });
    await tick();
    events.queue({ why: 'Waiting for next available executor' });
    events.queue({ why: 'Waiting for next available executor' });
    assert.deepEqual([coordinator.snapshot('ws', 'queued').phase, coordinator.snapshot('ws', 'queued').queuePosition], ['queued', 0]);

    events.assign({ buildId: 7, buildUrl: 'http://jenkins.test/job/x/7/' });
    const assigned = coordinator.snapshot('ws', 'queued');
    assert.deepEqual([assigned.phase, assigned.queuePosition, assigned.buildId], ['running', null, 7]);

    events.fail(Object.assign(new Error('boom'), { jenkinsTriggered: true }));
    await assert.rejects(pending, /boom/u);
    assert.equal(coordinator.snapshot('ws', 'queued').status, 'error', 'no verdict: the test itself did not fail');
  });
});
