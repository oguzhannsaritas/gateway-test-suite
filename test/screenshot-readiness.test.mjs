import assert from 'node:assert/strict';
import { it } from 'node:test';
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { createScreenshotReadiness } from '../server/services/screenshot-readiness.js';
import { createLocalExecutor } from '../server/services/executor.js';

it('captures SPA steps after requests and delayed skeleton rendering have completed', async (t) => {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), 'screenshot-ready-'));
  t.after(() => fs.rm(rootDir, { recursive: true, force: true }));
  const server = http.createServer((req, res) => {
    if (req.url === '/data') return setTimeout(() => res.end('Loaded content'), 300);
    res.setHeader('Content-Type', 'text/html');
    res.end(`<button onclick="load()">Open</button><main>Ready</main>
      <div class="skeleton" style="display:none">Hidden skeleton must not block</div>
      <script>async function load(){
        document.querySelector('main').innerHTML='<div data-ui="content-skeleton">Loading</div>';
        const text=await (await fetch('/data')).text();
        setTimeout(()=>document.querySelector('main').textContent=text,350);
      }</script>`);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const captured = [];
  const executor = createLocalExecutor({ rootDir, chromium: { launch: async (options) => {
    const browser = await chromium.launch(options);
    const newContext = browser.newContext.bind(browser);
    browser.newContext = async (options) => {
      const context = await newContext(options);
      const newPage = context.newPage.bind(context);
      context.newPage = async () => {
        const page = await newPage();
        const screenshot = page.screenshot.bind(page);
        page.screenshot = async (options) => {
          captured.push(await page.locator('main').textContent());
          return screenshot(options);
        };
        return page;
      };
      return context;
    };
    return browser;
  } } });
  const result = await executor.execute({ name: 'spa-ready', type: 'e2e', steps: [
    { testButton: 'Goto URL', selectedStep: `http://127.0.0.1:${server.address().port}` },
    { testButton: 'Click Button', selectedStep: 'button' },
  ] }, { video: false });
  assert.equal(result.status, 'passed');
  assert.deepEqual(captured, ['Ready', 'Loaded content']);
  assert.ok(result.steps[1].durationMs >= 650);
  assert.ok(!result.logs.some((log) => log.message.includes('readiness timed out')));
});

it('bounds the wait and reports persistent loading instead of waiting forever', async (t) => {
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setContent('<main aria-busy="true">Loading</main>');
  const readiness = createScreenshotReadiness(page);
  t.after(() => readiness.dispose());
  const state = await readiness.wait({ timeoutMs: 300, quietMs: 50 });
  assert.equal(state.ready, false);
  assert.match(state.reason, /visible loading=true/u);
});
