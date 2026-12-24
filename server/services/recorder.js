import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn as nodeSpawn } from 'node:child_process';
import { validateUrl } from '../utils/validation.js';

const serviceDirectory = path.dirname(fileURLToPath(import.meta.url));
const defaultScript = path.resolve(serviceDirectory, '..', 'browser', 'recorder-process.js');

/** One recorder session, bound to the live-step buffer of a single user. */
export function createRecorder({
  rootDir = process.cwd(),
  liveStore,
  scriptPath = defaultScript,
  spawn = nodeSpawn,
  stopTimeoutMs = 8_000,
  unwatchedTimeoutMs = 60_000,
} = {}) {
  let active = null;
  let starting = false;
  let lastExit = null;

  function capture(buffer, value) {
    buffer.push(String(value));
    if (buffer.length > 100) buffer.splice(0, buffer.length - 100);
  }

  function notify(session, event) {
    for (const listener of session.watchers) listener(event);
  }

  /** A browser shown only in the panel would run unseen once the viewer is gone. */
  function stopWhenUnwatched(session) {
    clearTimeout(session.unwatchedTimer);
    if (session.view !== 'panel' || session.exited || session.watchers.size) return;
    session.unwatchedTimer = setTimeout(() => {
      if (active === session && !session.watchers.size) void stop().catch(() => {});
    }, unwatchedTimeoutMs);
    session.unwatchedTimer.unref?.();
  }

  /**
   * `view`: 'window' opens on this machine's screen, 'panel' is shown in the panel.
   * `remote`: used from another computer, which takes the system admin's permission.
   */
  async function start({ url, language, theme, view = 'window', remote = false } = {}) {
    if (active || starting) {
      const error = new Error('A recorder session is already running');
      error.statusCode = 409;
      throw error;
    }
    const target = url ? validateUrl(url) : 'about:blank';
    starting = true;
    try {
      await liveStore.writeLive([]);
    } finally {
      starting = false;
    }
    const child = spawn(process.execPath, [scriptPath, target], {
      cwd: rootDir,
      env: {
        ...process.env,
        RECORDER_HEADLESS: 'false',
        RECORDER_VIEW: view,
        RECORDER_LANGUAGE: language === 'en' ? 'en' : 'tr',
        RECORDER_THEME: theme === 'dark' ? 'dark' : 'light',
      },
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    });
    const stdout = [];
    const stderr = [];
    child.stdout?.on('data', (value) => capture(stdout, value));
    child.stderr?.on('data', (value) => capture(stderr, value));
    const session = {
      child,
      target,
      view,
      remote,
      watchers: new Set(),
      unwatchedTimer: null,
      frame: null,
      screen: null,
      startedAt: new Date().toISOString(),
      stdout,
      stderr,
      paused: false,
      exited: false,
      stopRequested: false,
      finalizing: null,
      pendingLiveSteps: null,
      inFlightLiveSteps: null,
      liveWrite: Promise.resolve(),
      liveWriteRunning: false,
      liveWriteBlocked: false,
    };

    const flushLiveSteps = () => {
      if (session.liveWriteRunning) return;
      session.liveWriteRunning = true;
      session.liveWrite = (async () => {
        while (session.pendingLiveSteps) {
          const steps = session.pendingLiveSteps;
          session.pendingLiveSteps = null;
          session.inFlightLiveSteps = steps;
          await liveStore.writeLive(steps);
          session.inFlightLiveSteps = null;
          notify(session, { type: 'changed' });
        }
      })().catch((error) => {
        // Keep the last unsaved snapshot available for the next recorder event
        // or the explicit stop flush. A newer pending snapshot always wins.
        if (!session.pendingLiveSteps && session.inFlightLiveSteps) {
          session.pendingLiveSteps = session.inFlightLiveSteps;
          session.liveWriteBlocked = true;
        }
        session.inFlightLiveSteps = null;
        capture(stderr, `Live recorder sync failed: ${error?.message || error}\n`);
      }).finally(() => {
        session.liveWriteRunning = false;
        if (session.pendingLiveSteps && !session.liveWriteBlocked) flushLiveSteps();
      });
    };

    child.on('message', (message) => {
      if (message?.type === 'recorder:state' && typeof message.paused === 'boolean') {
        session.paused = message.paused;
        notify(session, { type: 'changed' });
        return;
      }
      if (message?.type === 'recorder:frame') {
        session.frame = Buffer.from(message.data, 'base64');
        notify(session, { type: 'frame', frame: session.frame });
        return;
      }
      if (message?.type === 'recorder:screen') {
        session.screen = message.screen;
        notify(session, { type: 'screen', screen: session.screen });
        return;
      }
      if (message?.type === 'recorder:notice') {
        notify(session, { type: 'notice', message: message.message });
        return;
      }
      if (message?.type !== 'recorder:live-steps' || !Array.isArray(message.steps)) return;
      // Input events can arrive once per keystroke. Keep only the newest
      // snapshot while a write is in flight so the live table stays current
      // without building a long write queue.
      session.pendingLiveSteps = message.steps;
      session.liveWriteBlocked = false;
      flushLiveSteps();
    });

    active = session;
    stopWhenUnwatched(session);
    child.once('exit', (code, signal) => {
      session.exited = true;
      clearTimeout(session.unwatchedTimer);
      notify(session, { type: 'end' });
      session.watchers.clear();
      lastExit = {
        code,
        signal,
        finishedAt: new Date().toISOString(),
        stderr: stderr.join('').slice(-8_000),
      };
      void finishSession(session).catch((error) => {
        capture(stderr, `Final recorder sync failed: ${error?.message || error}\n`);
        lastExit.stderr = stderr.join('').slice(-8_000);
      });
    });
    return { started: true, view, pid: child.pid, url: target, startedAt: active.startedAt, steps: [] };
  }

  async function waitForExit(session) {
    const { child } = session;
    if (session.exited || child.exitCode !== null) return;
    await new Promise((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve();
      };
      child.once('exit', finish);
      const timer = setTimeout(() => {
        child.kill('SIGKILL');
        finish();
      }, stopTimeoutMs);
    });
  }

  function finishSession(session) {
    session.finalizing ??= (async () => {
      // The latest snapshot may arrive while the previous write is pending.
      // Drain both before exposing a completed recording to the panel.
      while (session.liveWriteRunning) await session.liveWrite;
      if (session.pendingLiveSteps) await liveStore.writeLive(session.pendingLiveSteps);
    })().finally(() => {
      if (active === session) active = null;
    });
    return session.finalizing;
  }

  async function stop() {
    const current = active;
    if (current) {
      if (!current.exited && current.child.exitCode === null && !current.stopRequested) {
        current.stopRequested = true;
        current.child.kill('SIGTERM');
      }
      await waitForExit(current);
      await finishSession(current);
    }
    const steps = await liveStore.readLive();
    return {
      stopped: true,
      steps,
      exit: lastExit,
      logs: current ? current.stdout.join('').slice(-8_000) : '',
    };
  }

  function sendControl(type, details) {
    if (!active || active.exited || active.stopRequested || active.child.exitCode !== null) {
      const error = new Error('No recorder session is running');
      error.statusCode = 409;
      throw error;
    }
    active.child.send?.({ type, ...details });
  }

  function requirePanelView() {
    if (active?.view === 'panel' && !active.exited) return active;
    const error = new Error('No recorder session is shown in the panel');
    error.statusCode = 409;
    throw error;
  }

  /** Follow the browser shown in the panel; returns the function that stops following. */
  function watch(listener, { remote = false } = {}) {
    const session = requirePanelView();
    if (remote) session.remote = true;
    session.watchers.add(listener);
    clearTimeout(session.unwatchedTimer);
    if (session.screen) listener({ type: 'screen', screen: session.screen });
    if (session.frame) listener({ type: 'frame', frame: session.frame });
    return () => {
      if (session.watchers.delete(listener)) stopWhenUnwatched(session);
    };
  }

  function input(events) {
    requirePanelView();
    sendControl('recorder:input', { events });
  }

  /**
   * Remove one captured step. While the browser is open the recorder process
   * owns the action list, so it must drop the step too or its next snapshot
   * would bring the step back.
   */
  async function removeStep(target = {}) {
    const steps = await liveStore.removeLive(target);
    if (active && active.child.exitCode === null) {
      active.child.send?.({ type: 'recorder:remove-step', id: target.id, index: target.index });
    }
    return steps;
  }

  async function pause() {
    sendControl('recorder:pause');
    active.paused = true;
    return { paused: true, pid: active.child.pid, steps: await liveStore.readLive() };
  }

  async function resume() {
    sendControl('recorder:resume');
    active.paused = false;
    return { resumed: true, pid: active.child.pid, steps: await liveStore.readLive() };
  }

  function status() {
    return {
      running: Boolean(active),
      paused: Boolean(active?.paused),
      view: active?.view || null,
      remote: Boolean(active?.remote),
      pid: active?.child.pid || null,
      startedAt: active?.startedAt || null,
      lastExit,
    };
  }

  return { start, pause, resume, stop, removeStep, status, watch, input };
}

/**
 * Recorder sessions keyed by user, so two people can record at the same time
 * without seeing or stopping each other's browser.
 */
export function createRecorderHub({ rootDir, liveStoreFor, ...options } = {}) {
  const recorders = new Map();
  const forUser = (userId) => {
    if (!recorders.has(userId)) {
      recorders.set(userId, createRecorder({ rootDir, liveStore: liveStoreFor(userId), ...options }));
    }
    return recorders.get(userId);
  };
  async function stopAll() {
    await Promise.all([...recorders.values()]
      .filter((recorder) => recorder.status().running)
      .map((recorder) => recorder.stop().catch(() => {})));
  }
  return { forUser, stopAll };
}

export default createRecorder;
