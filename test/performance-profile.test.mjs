import assert from 'node:assert/strict';
import { it } from 'node:test';
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createLocalExecutor } from '../server/services/executor.js';

it('keeps failed speed samples in averages and preserves missing metrics as null', async (t) => {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), 'speed-average-'));
  t.after(() => fs.rm(rootDir, { recursive: true, force: true }));
  const samples = [
    { loadMs: 100, ttfbMs: 20, fcpMs: 80 },
    { loadMs: 900, ttfbMs: 180, fcpMs: 800 },
    { loadMs: 500, ttfbMs: 100, fcpMs: null },
  ];
  const executor = createLocalExecutor({ rootDir, chromium: { launch: async () => ({
    newPage: async () => ({ goto: async () => ({ status: () => 200 }), evaluate: async () => samples.shift(), screenshot: async () => {} }),
    close: async () => {},
  }) } });
  const result = await executor.execute({ name: 'averages', type: 'speed', speedConfig: { url: 'https://example.test', runs: 3, thresholds: { loadMs: 600 } } });
  assert.equal(result.status, 'failed');
  assert.equal(result.metrics.speed.successfulRuns, 1);
  assert.equal(result.metrics.speed.measuredRuns, 3);
  assert.deepEqual(result.metrics.speed.average, { loadMs: 500, ttfbMs: 100, fcpMs: 440 });
  assert.equal(result.steps[2].metrics.fcpMs, null);
  assert.match(result.steps[2].error, /fcpMs could not be measured/u);
});

it('waits for real first paint, fails HTTP errors, and retains their measurements', async (t) => {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), 'speed-browser-'));
  t.after(() => fs.rm(rootDir, { recursive: true, force: true }));
  const server = http.createServer((req, res) => {
    res.writeHead(req.url === '/error' ? 500 : 200, { 'Content-Type': 'text/html' });
    res.end('<!doctype html><body><script>setTimeout(()=>{document.body.textContent="First paint"},120)</script></body>');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const executor = createLocalExecutor({ rootDir });
  for (const route of ['/ok', '/error']) {
    const result = await executor.execute({ name: 'paint-check', type: 'mixed', flow: [{ id: 'speed-profile', kind: 'speed', config: {
      url: `http://127.0.0.1:${server.address().port}${route}`, runs: 2,
      thresholds: { loadMs: 3000, ttfbMs: 800, fcpMs: 1800 },
    } }] });
    assert.equal(result.status, route === '/error' ? 'failed' : 'passed');
    assert.equal(result.metrics.speed.measuredRuns, 2);
    assert.equal(result.metrics.speed.successfulRuns, route === '/error' ? 0 : 2);
    assert.ok(result.metrics.speed.average.fcpMs >= 100);
    assert.equal(result.artifacts.screenshots.length, 2);
    for (const step of result.steps) {
      assert.ok(step.metrics.fcpMs >= 100);
      assert.ok(step.metrics.loadMs > 0);
      assert.equal(step.responseStatus, route === '/error' ? 500 : 200);
      if (route === '/error') assert.match(step.error, /HTTP 500/u);
    }
  }
});

it('waits for SPA content for passed and failed screenshots after freezing speed metrics', async (t) => {
  const { chromium } = await import('playwright');
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), 'speed-ready-'));
  t.after(() => fs.rm(rootDir, { recursive: true, force: true }));
  const server = http.createServer((req, res) => {
    if (req.url === '/data') return setTimeout(() => res.end('Loaded content'), 650);
    res.setHeader('Content-Type', 'text/html');
    res.end(`<!doctype html><body><h1>Performance page</h1><main data-ui="content-skeleton">Loading</main>
      <script>fetch('/data').then(r=>r.text()).then(text=>setTimeout(()=>{
        document.querySelector('main').outerHTML='<main>'+text+'</main>';
        document.body.dataset.ready='true';
      },250));</script></body>`);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const capturedMetrics = [];
  const screenshotStates = [];
  const executor = createLocalExecutor({ rootDir, chromium: { launch: async (options) => {
    const browser = await chromium.launch(options);
    const newPage = browser.newPage.bind(browser);
    browser.newPage = async (options) => {
      const page = await newPage(options);
      const evaluate = page.evaluate.bind(page);
      page.evaluate = async (...args) => {
        const value = await evaluate(...args);
        if (value && Object.hasOwn(value, 'fcpMs')) {
          capturedMetrics.push({ value: { ...value }, ready: await evaluate(() => document.body.dataset.ready === 'true') });
        }
        return value;
      };
      const screenshot = page.screenshot.bind(page);
      page.screenshot = async (options) => {
        screenshotStates.push(await evaluate(() => ({ ready: document.body.dataset.ready === 'true', content: document.querySelector('main').textContent })));
        return screenshot(options);
      };
      return page;
    };
    return browser;
  } } });
  for (const [index, loadMs] of [5000, 0].entries()) {
    const result = await executor.execute({ name: 'speed-ready', type: 'speed', speedConfig: {
      url: `http://127.0.0.1:${server.address().port}`, runs: 1,
      thresholds: { loadMs, ttfbMs: 5000, fcpMs: 5000 },
    } });
    assert.equal(result.status, index === 0 ? 'passed' : 'failed');
    assert.equal(capturedMetrics[index].ready, false, 'metrics must be collected before the content wait');
    assert.deepEqual(result.steps[0].metrics, capturedMetrics[index].value);
    assert.deepEqual(result.metrics.speed.samples[0], capturedMetrics[index].value);
    for (const key of ['loadMs', 'ttfbMs', 'fcpMs']) {
      assert.equal(result.metrics.speed.average[key], Math.round(capturedMetrics[index].value[key]));
    }
    assert.deepEqual(screenshotStates[index], { ready: true, content: 'Loaded content' });
    assert.equal(result.artifacts.screenshots.length, 1);
    assert.ok(!result.logs.some((log) => /readiness timed out/u.test(log.message)));
  }
});
