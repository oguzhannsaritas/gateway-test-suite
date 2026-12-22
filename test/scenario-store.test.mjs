import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, describe, it } from 'node:test';

import { createCollections, scopeCollection } from '../server/storage/collection.js';
import { createLiveRecordingStore, createScenarioStore } from '../server/services/scenario-store.js';
import { createRunHistoryStore } from '../server/services/history-store.js';

describe('workspace-scoped stores on the JSON storage engine', () => {
  let collections;

  beforeEach(async (context) => {
    const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'gts-store-'));
    collections = createCollections({ engine: 'filesystem', dataDir });
    context.after(() => fs.rm(dataDir, { recursive: true, force: true }));
  });

  const scenariosOf = (workspaceId) => createScenarioStore({
    scenarios: scopeCollection(collections('Tests'), { workspaceId }),
  });

  it('saves, lists and reads a scenario while keeping its creation time on update', async () => {
    const store = scenariosOf('ws-a');
    const first = await store.save({
      name: 'login',
      type: 'e2e',
      steps: [{ testButton: 'Goto URL', selectedStep: 'https://app.test/login' }],
    }, { author: 'alice' });
    assert.equal(first.createdBy, 'manual');
    assert.equal(first.author, 'alice');
    assert.ok(first.steps[0].id);

    const second = await store.save({ ...first, steps: [...first.steps, { testButton: 'Scroll', selectedStep: 'down' }] }, { author: 'bob' });
    assert.equal(second.createdAt, first.createdAt);
    assert.equal(second.author, 'alice');
    assert.equal(second.updatedByUser, 'bob');
    assert.deepEqual((await store.list()).map((scenario) => scenario.name), ['login']);
    assert.equal((await store.get('login.spec.js')).steps.length, 2);
  });

  it('keeps schedule and automation edits committed while a definition save is in progress', async () => {
    const scoped = scopeCollection(collections('Tests'), { workspaceId: 'shared' });
    const settings = createScenarioStore({ scenarios: scoped });
    const definition = { name: 'health', type: 'backend', backendConfig: {
      requests: [{ name: 'health', url: 'https://app.test/health' }],
    } };
    await settings.save(definition, { author: 'alice' });
    const stale = await settings.setSchedule('health', { enabled: true });
    const editor = createScenarioStore({ scenarios: { ...scoped, async upsertKeeping(...args) {
      await settings.setSchedule('health', { enabled: false });
      await settings.setAutomation('health', { branches: ['main'] });
      return scoped.upsertKeeping(...args);
    } } });
    const saved = await editor.save(stale, { author: 'bob' });
    assert.deepEqual(saved.schedule, { enabled: false });
    assert.deepEqual(saved.automation, { branches: ['main'] });
    assert.equal(saved.author, 'alice');
    assert.equal(saved.updatedByUser, 'bob');
    assert.deepEqual(await settings.get('health'), saved);
  });

  it('never exposes one workspace\'s scenarios to another, even under the same name', async () => {
    const alice = scenariosOf('ws-a');
    const bob = scenariosOf('ws-b');
    await alice.save({ name: 'shared-name', type: 'e2e', steps: [{ testButton: 'Goto URL', selectedStep: 'https://a.test/' }] });
    await bob.save({ name: 'shared-name', type: 'e2e', steps: [{ testButton: 'Goto URL', selectedStep: 'https://b.test/' }] });

    assert.equal((await alice.get('shared-name')).steps[0].selectedStep, 'https://a.test/');
    assert.equal((await bob.get('shared-name')).steps[0].selectedStep, 'https://b.test/');
    assert.equal((await alice.remove('shared-name')).deleted, true);
    await assert.rejects(alice.get('shared-name'), { statusCode: 404 });
    assert.equal((await bob.list()).length, 1);
    assert.equal('workspaceId' in (await bob.get('shared-name')), false);
  });

  it('rejects hostile scenario names', async () => {
    const store = scenariosOf('ws-a');
    for (const name of ['../escape', 'a/b', '', '..', 'con']) {
      await assert.rejects(store.save({ name, type: 'e2e', steps: [] }), /Scenario name/u);
    }
  });

  it('keeps a separate live recorder buffer per user', async () => {
    const liveOf = (userId) => createLiveRecordingStore({
      liveRecordings: scopeCollection(collections('Live Recording'), { userId }),
    });
    const alice = liveOf('alice');
    const bob = liveOf('bob');
    await alice.writeLive([
      { type: 'goto', url: 'https://a.test/', sequence: 0 },
      { type: 'click', selector: '#go', sequence: 1 },
    ]);
    await bob.writeLive([{ type: 'goto', url: 'https://b.test/', sequence: 0 }]);

    assert.deepEqual((await alice.readLive()).map((step) => step.id), ['recorded-0', 'recorded-1']);
    assert.equal((await alice.removeLive({ id: 'recorded-0' })).length, 1);
    assert.equal((await alice.removeLive({ index: 0 })).length, 0);
    assert.equal((await bob.readLive()).length, 1);
    await assert.rejects(alice.removeLive({ index: 4 }), /valid live step/u);
    await assert.rejects(alice.writeLive('nope'), /must be an array/u);
  });

  it('detaches deleted media from the runs that referenced it', async () => {
    const history = createRunHistoryStore({ runs: scopeCollection(collections('Test Runs'), { workspaceId: 'ws-a' }) });
    await history.add({
      runId: 'run-1',
      startedAt: '2026-01-01T10:00:00.000Z',
      artifacts: { screenshots: ['/api/media/image/a', '/api/media/image/b'], videos: ['/api/media/video/v'] },
      steps: [{ screenshot: '/api/media/image/a' }, { screenshot: '/api/media/image/b' }],
    });
    assert.equal(await history.detachMedia(['/api/media/image/a', '/api/media/video/v']), 1);
    const run = await history.findByRunId('run-1');
    assert.deepEqual(run.artifacts, { screenshots: ['/api/media/image/b'], videos: [] });
    assert.deepEqual(run.steps.map((step) => step.screenshot), [null, '/api/media/image/b']);
  });
});
