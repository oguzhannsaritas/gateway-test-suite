#!/usr/bin/env node
import { chromium } from 'playwright';
import { installRecorder } from './recorder-init.js';
import { openRecorderControls } from './recorder-controls.js';
import { trackNewRecorderPages } from './recorder-pages.js';
import { createRecorderScreen, SCREEN_SIZE } from './recorder-screen.js';
import { validateUrl } from '../utils/validation.js';

/**
 * Child process that drives the recorder browser: a window on this machine, or
 * (RECORDER_VIEW=panel) a hidden browser shown inside the panel. It reports the
 * recorded action list to the parent over IPC after every change and exits
 * when the browser closes or the parent asks it to stop.
 */
const inPanel = process.env.RECORDER_VIEW === 'panel';
const headless = inPanel || process.env.RECORDER_HEADLESS === 'true';
const requestedUrl = process.argv[2];
const targetUrl = requestedUrl && requestedUrl !== 'about:blank' ? validateUrl(requestedUrl) : 'about:blank';

let recordedActions = [];
let sequence = 0;
let paused = false;
let stopping = false;
let refreshControls;
let screen;
let lastInteractionAt = 0;
const RECORDED_ACTION_TYPES = new Set(['goto', 'click', 'fill', 'check', 'uncheck', 'selectOption', 'press']);

function persist() {
  process.send?.({ type: 'recorder:live-steps', steps: recordedActions });
}

function recordAction(input) {
  if (paused || stopping) return;
  if (!input || !RECORDED_ACTION_TYPES.has(input.type)) return;
  const action = {
    type: input.type,
    ...(input.url ? { url: input.url } : {}),
    ...(input.type === 'goto' ? {
      navigationMode: input.navigationMode || (lastInteractionAt && Date.now() - lastInteractionAt <= 15_000 ? 'wait' : 'navigate'),
    } : {}),
    ...(input.selector ? { selector: String(input.selector) } : {}),
    ...(Array.isArray(input.locatorCandidates) ? { locatorCandidates: input.locatorCandidates } : {}),
    ...(input.value !== undefined ? { value: String(input.value) } : {}),
    ...(Array.isArray(input.optionValues)
      ? { optionValues: input.optionValues.map((value) => String(value)) }
      : {}),
    ...(typeof input.multiple === 'boolean' ? { multiple: input.multiple } : {}),
    timestamp: Number.isFinite(Number(input.timestamp)) ? Number(input.timestamp) : performance.now(),
    sequence,
  };
  sequence += 1;
  if (action.type !== 'goto') lastInteractionAt = Date.now();

  const last = recordedActions.at(-1);
  if (action.type === 'goto' && last?.type === 'goto' && last.url === action.url) return;
  if (action.type === 'fill' && last?.type === 'fill' && last.selector === action.selector) {
    // Input events fire per keystroke; keep the final value as one meaningful step.
    recordedActions[recordedActions.length - 1] = { ...action, sequence: last.sequence };
  } else {
    recordedActions.push(action);
  }
  persist();
}

persist();

const browser = await chromium.launch({
  headless,
  args: ['--start-maximized', '--window-size=1710,1112'],
});
const context = await browser.newContext({ viewport: inPanel ? SCREEN_SIZE : null });

let resolveDone;
const done = new Promise((resolve) => { resolveDone = resolve; });
async function shutdown() {
  if (stopping) return;
  stopping = true;
  screen?.close();
  await browser.close().catch(() => {});
  resolveDone();
}

function setPaused(value) {
  if (stopping) return;
  paused = value;
  const state = { paused };
  process.send?.({ type: 'recorder:state', ...state });
  void refreshControls?.(state);
}

function control(action) {
  if (action === 'pause') setPaused(true);
  else if (action === 'resume') setPaused(false);
  else if (action === 'stop') void shutdown();
  else if (action !== 'status') throw new Error('Unknown recorder command.');
  return { paused };
}

process.once('SIGTERM', () => { void shutdown(); });
process.once('SIGINT', () => { void shutdown(); });
browser.once('disconnected', () => resolveDone());

await context.exposeFunction('__e2eRecordAction', recordAction);
await context.addInitScript(installRecorder);
if (inPanel) {
  // Nobody can see or close this browser, so it must not outlive the API.
  process.once('disconnect', () => { void shutdown(); });
  screen = await createRecorderScreen({
    context, recordAction, validateUrl, send: (message) => { if (process.connected && !stopping) process.send(message); },
  });
}
const page = await context.newPage();
trackNewRecorderPages({ context, primaryPage: page, recordAction });

const watchForClose = (target) => target.once('close', () => {
  if (context.pages().every((openPage) => openPage.isClosed())) void shutdown();
});
watchForClose(page);
context.on('page', watchForClose);

process.on('message', (message) => {
  if (stopping) return;
  if (message?.type === 'recorder:pause') setPaused(true);
  if (message?.type === 'recorder:resume') setPaused(false);
  if (message?.type === 'recorder:input') void screen?.input(message.events);
  if (message?.type === 'recorder:remove-step') {
    const before = recordedActions.length;
    recordedActions = message.id !== undefined
      ? recordedActions.filter((action) => `recorded-${action.sequence}` !== String(message.id))
      : recordedActions.filter((_action, index) => index !== message.index);
    if (recordedActions.length !== before) persist();
  }
});

try {
  if (!headless) {
    try {
      refreshControls = await openRecorderControls({
        browser, targetPage: page, control,
        language: process.env.RECORDER_LANGUAGE, theme: process.env.RECORDER_THEME,
      });
    } catch (error) {
      if (!stopping) console.error('Could not open recording controls:', error.message);
    }
  }
  if (targetUrl !== 'about:blank' && !stopping) {
    await page.goto(targetUrl);
    recordAction({ type: 'goto', url: page.url(), navigationMode: 'navigate', timestamp: performance.now() });
  }
  await done;
} catch (error) {
  if (!stopping) throw error;
} finally {
  // Close IPC after the final snapshot so a stop does not leave the worker alive.
  if (process.connected) process.disconnect();
}
