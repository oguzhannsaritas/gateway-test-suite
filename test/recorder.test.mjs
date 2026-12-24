import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { describe, it } from 'node:test';

import { createRecorder, createRecorderHub } from '../server/services/recorder.js';

class FakeChild extends EventEmitter {
  constructor() {
    super();
    this.pid = 4242;
    this.exitCode = null;
    this.stdout = new EventEmitter();
    this.stderr = new EventEmitter();
    this.signals = [];
    this.messages = [];
  }

  kill(signal) {
    this.signals.push(signal);
    queueMicrotask(() => {
      this.exitCode = 0;
      this.emit('exit', 0, signal);
    });
    return true;
  }

  send(message) {
    this.messages.push(message);
    return true;
  }
}

function createHarness({ failWrites = 0 } = {}) {
  const child = new FakeChild();
  const spawnCalls = [];
  const writes = [];
  let remainingFailures = failWrites;
  let stored = [];
  const liveStore = {
    async writeLive(steps) {
      if (remainingFailures > 0) {
        remainingFailures -= 1;
        throw new Error('storage unavailable');
      }
      writes.push(steps);
      stored = steps;
      return steps;
    },
    async readLive() {
      return stored.map((step, index) => ({ id: `recorded-${step.sequence ?? index}`, ...step }));
    },
    async removeLive({ id }) {
      stored = stored.filter((step) => `recorded-${step.sequence}` !== id);
      return this.readLive();
    },
  };
  const recorder = createRecorder({
    rootDir: '/isolated',
    liveStore,
    scriptPath: '/isolated/recorder-process.js',
    spawn: (command, args, options) => {
      spawnCalls.push({ command, args, options });
      return child;
    },
    stopTimeoutMs: 50,
  });
  return { recorder, child, spawnCalls, writes, liveStore };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

describe('recorder service', () => {
  it('clears the live buffer and starts a headed recorder process over IPC', async () => {
    const { recorder, spawnCalls, writes } = createHarness();
    const session = await recorder.start({ url: 'https://example.test' });

    assert.equal(session.started, true);
    assert.equal(session.url, 'https://example.test/');
    assert.deepEqual(writes, [[]]);
    assert.deepEqual(spawnCalls[0].args, ['/isolated/recorder-process.js', 'https://example.test/']);
    assert.equal(spawnCalls[0].options.env.RECORDER_HEADLESS, 'false');
    assert.deepEqual(spawnCalls[0].options.stdio, ['ignore', 'pipe', 'pipe', 'ipc']);
    assert.equal(recorder.status().running, true);
  });

  it('rejects an invalid URL and a duplicate start', async () => {
    const { recorder, spawnCalls } = createHarness();
    await assert.rejects(recorder.start({ url: 'javascript:alert(1)' }), /http\(s\)/u);
    await recorder.start({});
    await assert.rejects(recorder.start({}), { statusCode: 409 });
    assert.equal(spawnCalls.length, 1);
  });

  it('streams IPC snapshots into the live buffer and pauses/resumes the same process', async () => {
    const { recorder, child, writes } = createHarness();
    await recorder.start({});
    child.emit('message', { type: 'recorder:live-steps', steps: [{ type: 'goto', url: 'https://a.test/', sequence: 0 }] });
    child.emit('message', { type: 'something-else', steps: [] });
    await flush();
    assert.equal(writes.at(-1).length, 1);

    assert.equal((await recorder.pause()).paused, true);
    assert.equal(recorder.status().paused, true);
    assert.equal((await recorder.resume()).resumed, true);
    assert.deepEqual(child.messages.map((message) => message.type), ['recorder:pause', 'recorder:resume']);
  });

  it('syncs control-window changes and keeps the final snapshot before reporting completion', async () => {
    const { recorder, child, liveStore } = createHarness();
    await recorder.start({ language: 'en', theme: 'dark' });
    child.emit('message', { type: 'recorder:state', paused: true });
    assert.equal(recorder.status().paused, true);
    child.emit('message', { type: 'recorder:state', paused: false });
    assert.equal(recorder.status().paused, false);

    const write = liveStore.writeLive;
    let completeWrite;
    liveStore.writeLive = async (steps) => {
      await new Promise((resolve) => { completeWrite = resolve; });
      return write(steps);
    };
    child.emit('message', { type: 'recorder:live-steps', steps: [{ type: 'goto', url: 'https://example.test/', sequence: 0 }] });
    child.exitCode = 0;
    child.emit('exit', 0, null);
    assert.equal(recorder.status().running, true);
    await assert.rejects(recorder.start({}), { statusCode: 409 });
    completeWrite();
    await flush();
    assert.equal(recorder.status().running, false);
    assert.equal((await liveStore.readLive())[0].id, 'recorded-0');
  });

  it('removes a step from both the buffer and the running recorder process', async () => {
    const { recorder, child } = createHarness();
    await recorder.start({});
    child.emit('message', {
      type: 'recorder:live-steps',
      steps: [{ type: 'goto', url: 'https://a.test/', sequence: 0 }, { type: 'click', selector: '#x', sequence: 1 }],
    });
    await flush();
    const steps = await recorder.removeStep({ id: 'recorded-0' });
    assert.deepEqual(steps.map((step) => step.id), ['recorded-1']);
    assert.deepEqual(child.messages.at(-1), { type: 'recorder:remove-step', id: 'recorded-0', index: undefined });
  });

  it('keeps a snapshot whose write failed and flushes it on stop', async () => {
    const { recorder, child, writes } = createHarness();
    await recorder.start({});
    const harnessFailure = createHarness({ failWrites: 0 });
    void harnessFailure;
    const snapshot = [{ type: 'goto', url: 'https://kept.test/', sequence: 0 }];
    child.emit('message', { type: 'recorder:live-steps', steps: snapshot });
    child.stdout.emit('data', Buffer.from('recorder ready\n'));
    const stopped = await recorder.stop();

    assert.equal(stopped.stopped, true);
    assert.deepEqual(child.signals, ['SIGTERM']);
    assert.deepEqual(writes.at(-1), snapshot);
    assert.equal(stopped.steps[0].id, 'recorded-0');
    assert.match(stopped.logs, /recorder ready/u);
    assert.equal(recorder.status().running, false);
    await assert.rejects(recorder.pause(), { statusCode: 409 });
  });

  it('knows whether the recording is used from another computer', async () => {
    const here = createHarness().recorder;
    await here.start({ view: 'panel' });
    assert.equal(here.status().remote, false);
    here.watch(() => {}, { remote: true })();
    assert.equal(here.status().remote, true);
    await here.stop();
    assert.equal(here.status().remote, false);

    const elsewhere = createHarness().recorder;
    await elsewhere.start({ view: 'panel', remote: true });
    assert.equal(elsewhere.status().remote, true);
    await elsewhere.stop();
  });

  it('gives every user an independent recorder', async () => {
    const children = [];
    const hub = createRecorderHub({
      rootDir: '/isolated',
      scriptPath: '/isolated/recorder-process.js',
      spawn: () => {
        const child = new FakeChild();
        children.push(child);
        return child;
      },
      liveStoreFor: () => ({ writeLive: async (steps) => steps, readLive: async () => [] }),
    });
    await hub.forUser('alice').start({});
    await hub.forUser('bob').start({});
    assert.equal(children.length, 2);
    assert.equal(hub.forUser('alice'), hub.forUser('alice'));

    await hub.forUser('alice').stop();
    assert.equal(hub.forUser('alice').status().running, false);
    assert.equal(hub.forUser('bob').status().running, true);
    await hub.stopAll();
    assert.equal(hub.forUser('bob').status().running, false);
  });
});
