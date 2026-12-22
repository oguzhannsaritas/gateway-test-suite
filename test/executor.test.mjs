import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, describe, it } from 'node:test';

import { createLocalExecutor } from '../server/services/executor.js';
import { FakePage } from './helpers/fake-page.mjs';

describe('local executor scenario branches', () => {
  let rootDir;
  let persisted;
  let historyStore;

  beforeEach(async (context) => {
    rootDir = await fs.mkdtemp(path.join(os.tmpdir(), 'e2e-executor-'));
    persisted = [];
    historyStore = {
      async add(result) {
        persisted.push(result);
        return result;
      },
      async list() {
        return [...persisted];
      },
    };
    context.after(() => fs.rm(rootDir, { recursive: true, force: true }));
  });

  it('executes E2E steps, captures screenshots/logs, and stops after failure', async () => {
    const page = browserPage({ fail: ['locator.click', 'getByText.click'] });
    const browser = e2eBrowser(page);
    const chromium = {
      async launch(options) {
        browser.launchOptions = options;
        return browser;
      },
    };
    const executor = createLocalExecutor({
      rootDir,
      historyStore,
      chromium,
      headless: true,
    });

    const result = await executor.execute({
      name: 'e2e-branch',
      type: 'e2e',
      steps: [
        { id: 'goto', testButton: 'Goto URL', selectedStep: 'https://example.test' },
        { id: 'missing', testButton: 'Click Button', selectedStep: 'Missing button' },
        {
          id: 'never-run',
          testButton: 'Fill Button',
          selectedStep: '//*[@id="email"]',
          value: 'person@example.test',
        },
      ],
    });

    assert.equal(result.status, 'failed');
    assert.deepEqual(result.steps.map((step) => step.status), ['passed', 'failed']);
    assert.equal(result.steps[1].stepId, 'missing');
    assert.match(result.steps[1].error, /Synthetic getByText\.click failure/u);
    assert.deepEqual(result.artifacts.screenshots, [
      `screenshots/e2e-branch/${result.runId}/step-1-passed.png`,
      `screenshots/e2e-branch/${result.runId}/step-2-failed.png`,
    ]);
    assert.equal(page.screenshots.length, 2);
    assert.equal(page.calls.some((call) => call.method === 'fill'), false);
    assert.ok(result.logs.some((log) => log.level === 'success' && log.stepId === 'goto'));
    assert.ok(result.logs.some((log) => log.level === 'error' && log.stepId === 'missing'));
    assert.equal(browser.launchOptions.headless, true);
    assert.equal(browser.contextClosed, true);
    assert.equal(browser.closed, true);
    // Persistence belongs to the run coordinator, never to the engine.
    assert.equal(persisted.length, 0);
  });

  it('uses a sensitive fill value in the browser without returning it in results or logs', async () => {
    const page = browserPage();
    const executor = createLocalExecutor({
      rootDir,
      historyStore,
      chromium: { launch: async () => e2eBrowser(page) },
      headless: true,
    });

    const result = await executor.execute({
      name: 'private-local-login',
      type: 'e2e',
      steps: [{
        id: 'password',
        testButton: 'Fill Button',
        selectedStep: '//*[@id="login-password"]',
        value: 'runtime-only-password',
      }],
    }, { persist: false });

    assert.equal(result.status, 'passed');
    assert.deepEqual(page.calls.find((call) => call.method === 'fill')?.args, [
      '//*[@id="login-password"]',
      'runtime-only-password',
    ]);
    assert.equal(result.steps[0].value, '[REDACTED]');
    assert.equal(JSON.stringify(result).includes('runtime-only-password'), false);
  });

  it('executes API requests and records both passing and failing assertions', async () => {
    const calls = [];
    const responses = [
      new Response('{"ok":true}', { status: 200 }),
      new Response('unavailable', { status: 503 }),
    ];
    const executor = createLocalExecutor({
      rootDir,
      historyStore,
      fetch: async (url, options) => {
        calls.push({ url, options });
        return responses.shift();
      },
    });

    const result = await executor.execute({
      name: 'api-branch',
      type: 'api',
      apiConfig: {
        requests: [
          {
            method: 'GET',
            url: 'https://api.example.test/health',
            assertions: { status: 200, bodyContains: '"ok":true' },
          },
          {
            method: 'POST',
            url: 'https://api.example.test/login',
            body: { user: 'tester' },
            assertions: { status: 200 },
          },
        ],
      },
    }, { persist: false });

    assert.equal(result.status, 'failed');
    assert.deepEqual(result.steps.map((step) => step.status), ['passed', 'failed']);
    assert.match(result.steps[1].error, /Expected status 200, received 503/u);
    assert.equal(calls[1].options.method, 'POST');
    assert.equal(calls[1].options.body, '{"user":"tester"}');
    assert.equal(calls[1].options.headers['content-type'], 'application/json');
    assert.equal(persisted.length, 0);
  });

  it('executes a mixed flow in order while preserving the UI browser session', async () => {
    const page = browserPage();
    const browser = e2eBrowser(page);
    const fetchCalls = [];
    const executor = createLocalExecutor({
      rootDir,
      historyStore,
      chromium: { launch: async () => browser },
      fetch: async (url) => {
        fetchCalls.push(url);
        return new Response('{"ok":true}', { status: 200 });
      },
    });

    const result = await executor.execute({
      name: 'mixed-branch',
      type: 'mixed',
      flow: [
        { id: 'open', kind: 'e2e', step: { testButton: 'Goto URL', selectedStep: 'https://example.test' } },
        { id: 'health', kind: 'api', request: { method: 'GET', url: 'https://api.example.test/health', assertions: { status: 200 } } },
        { id: 'click', kind: 'e2e', step: { testButton: 'Click Button', selectedStep: '//*[@id="continue"]' } },
      ],
    }, { persist: false });

    assert.equal(result.status, 'passed');
    assert.deepEqual(result.steps.map((step) => step.stepId), ['open', 'health', 'click']);
    assert.ok(result.logs.some((log) => log.message.startsWith('▶️ Adım 02 başladı:')));
    assert.ok(result.logs.some((log) => log.message.startsWith('✅ Adım 02 tamamlandı:')));
    assert.deepEqual(fetchCalls, ['https://api.example.test/health']);
    assert.equal(page.calls.some((call) => call.method === 'locator.click'), true);
    assert.equal(browser.contextClosed, true);
    assert.equal(browser.closed, true);
  });

  it('passively captures a matched browser response without sending an API request', async () => {
    const network = {
      request: {
        method: () => 'POST',
        url: () => 'https://api.example.test/login?correlation=42',
        postData: () => '{"email":"tester@example.test"}',
      },
    };
    network.response = {
      request: () => network.request,
      status: () => 201,
      statusText: () => 'Created',
      headerValue: async () => 'application/json',
      text: async () => '{"token":"session-42","user":{"id":7}}',
    };
    const page = networkBrowserPage(network);
    const browser = e2eBrowser(page);
    let outgoingFetches = 0;
    const executor = createLocalExecutor({
      rootDir,
      historyStore,
      chromium: { launch: async () => browser },
      fetch: async () => {
        outgoingFetches += 1;
        throw new Error('The passive observer must never call fetch');
      },
    });

    const result = await executor.execute({
      name: 'observe-login-response',
      type: 'mixed',
      flow: [
        { id: 'login', kind: 'e2e', step: { testButton: 'Click Button', selectedStep: '//*[@id="login"]' } },
        {
          id: 'inspect-login',
          kind: 'api-observe',
          observation: {
            method: 'POST',
            url: 'https://api.example.test/login',
            capture: 'response',
            timeoutMs: 100,
          },
        },
      ],
    }, { persist: false });

    assert.equal(result.status, 'passed');
    assert.equal(outgoingFetches, 0);
    assert.deepEqual(result.steps.map((step) => step.stepId), ['login', 'inspect-login']);
    assert.deepEqual(result.steps[1].apiObservation.data, { token: '[REDACTED]', user: { id: 7 } });
    assert.equal(result.steps[1].apiObservation.status, 201);
    const observationLog = result.logs.find((log) => log.stepId === 'inspect-login' && log.details);
    assert.equal(observationLog.details.kind, 'api-observation');
    assert.deepEqual(observationLog.details.data, { token: '[REDACTED]', user: { id: 7 } });
  });

  it('captures request payloads and fails clearly when browser traffic does not match', async () => {
    const network = {
      request: {
        method: () => 'POST',
        url: () => 'https://api.example.test/login',
        postData: () => '{"email":"tester@example.test"}',
      },
    };
    network.response = {
      request: () => network.request,
      status: () => 200,
      text: async () => '{}',
    };
    const page = networkBrowserPage(network);
    const executor = createLocalExecutor({
      rootDir,
      historyStore,
      chromium: { launch: async () => e2eBrowser(page) },
    });

    const result = await executor.execute({
      name: 'observe-login-payload',
      type: 'mixed',
      flow: [
        { id: 'login', kind: 'e2e', step: { testButton: 'Click Button', selectedStep: '//*[@id="login"]' } },
        { id: 'payload', kind: 'api-observe', observation: { method: 'POST', url: 'https://api.example.test/login', capture: 'payload', timeoutMs: 50 } },
        { id: 'missing', kind: 'api-observe', observation: { method: 'GET', url: 'https://api.example.test/missing', capture: 'response', timeoutMs: 25 } },
      ],
    }, { persist: false });

    assert.equal(result.status, 'failed');
    assert.deepEqual(result.steps[1].apiObservation.data, { email: 'tester@example.test' });
    assert.equal(result.steps[2].status, 'failed');
    assert.match(result.steps[2].error, /No browser network request matched GET https:\/\/api\.example\.test\/missing/u);
  });

  it('checks System endpoints against each expected status', async () => {
    const statuses = [204, 503];
    const executor = createLocalExecutor({
      rootDir,
      historyStore,
      fetch: async () => new Response(null, { status: statuses.shift() }),
    });

    const result = await executor.execute({
      name: 'system-branch',
      type: 'system',
      systemConfig: {
        checks: [
          { name: 'ready', url: 'https://example.test/ready', expectStatus: 204 },
          { name: 'healthy', url: 'https://example.test/health', expectStatus: 200 },
        ],
      },
    }, { persist: false });

    assert.equal(result.status, 'failed');
    assert.deepEqual(result.steps.map((step) => step.status), ['passed', 'failed']);
    assert.equal(result.steps[0].responseStatus, 204);
    assert.match(result.steps[1].error, /Expected status 200, received 503/u);
  });

  it('collects Speed metrics and screenshots with a fake Chromium page', async () => {
    const samples = [
      { loadMs: 1_200, ttfbMs: 200, fcpMs: 500 },
      { loadMs: 800, ttfbMs: 150, fcpMs: 400 },
    ];
    const page = speedPage(samples);
    const browser = speedBrowser(page);
    const executor = createLocalExecutor({
      rootDir,
      historyStore,
      chromium: { launch: async () => browser },
      headless: true,
    });

    const result = await executor.execute({
      name: 'speed-branch',
      type: 'speed',
      speedConfig: {
        url: 'https://example.test',
        runs: 2,
        thresholds: { loadMs: 1_500, ttfbMs: 300, fcpMs: 600 },
      },
    }, { persist: false });

    assert.equal(result.status, 'passed');
    assert.deepEqual(result.steps.map((step) => step.status), ['passed', 'passed']);
    assert.deepEqual(result.metrics.speed.average, {
      loadMs: 1_000,
      ttfbMs: 175,
      fcpMs: 450,
    });
    assert.equal(result.metrics.speed.successfulRuns, 2);
    assert.deepEqual(result.artifacts.screenshots, [
      `screenshots/speed-branch/${result.runId}/speed-profile-run-1-passed.png`,
      `screenshots/speed-branch/${result.runId}/speed-profile-run-2-passed.png`,
    ]);
    assert.equal(page.gotoCalls.length, 2);
    assert.equal(browser.closed, true);
  });

  it('runs a bounded Stress workload and evaluates threshold metrics', async (context) => {
    const previousMax = process.env.MAX_STRESS_REQUESTS;
    process.env.MAX_STRESS_REQUESTS = '4';
    context.after(() => {
      if (previousMax === undefined) delete process.env.MAX_STRESS_REQUESTS;
      else process.env.MAX_STRESS_REQUESTS = previousMax;
    });
    let requests = 0;
    const executor = createLocalExecutor({
      rootDir,
      historyStore,
      fetch: async () => {
        requests += 1;
        return new Response(null, { status: 200 });
      },
    });

    const result = await executor.execute({
      name: 'stress-branch',
      type: 'stress',
      stressConfig: {
        url: 'https://example.test/load',
        concurrency: 1,
        durationSec: 0.05,
        thresholds: { errorRatePct: 0, p95Ms: 1_000 },
      },
    }, { persist: false });

    assert.equal(result.status, 'passed');
    assert.equal(result.steps[0].status, 'passed');
    assert.equal(result.metrics.stress.totalRequests, 4);
    assert.equal(result.metrics.stress.successfulRequests, 4);
    assert.equal(result.metrics.stress.errors, 0);
    assert.equal(result.metrics.stress.errorRatePct, 0);
    assert.ok(Number.isFinite(result.metrics.stress.p95Ms));
    assert.ok(Number.isFinite(result.metrics.stress.requestsPerSecond));
    assert.equal(requests, 4);
  });
});

function browserPage(options) {
  const page = new FakePage(options);
  page.screenshots = [];
  page.screenshot = async (input) => page.screenshots.push(input);
  page.on = () => page;
  page.video = () => undefined;
  return page;
}

function networkBrowserPage(network) {
  const page = browserPage();
  const listeners = new Map();
  page.on = (event, handler) => {
    const handlers = listeners.get(event) || [];
    handlers.push(handler);
    listeners.set(event, handlers);
    return page;
  };
  const emit = (event, value) => {
    for (const handler of listeners.get(event) || []) handler(value);
  };
  const originalLocator = page.locator.bind(page);
  page.locator = (...args) => {
    const locator = originalLocator(...args);
    const originalClick = locator.click.bind(locator);
    locator.click = async (...clickArgs) => {
      await originalClick(...clickArgs);
      emit('request', network.request);
      emit('response', network.response);
    };
    return locator;
  };
  return page;
}

function e2eBrowser(page) {
  return {
    contextClosed: false,
    closed: false,
    async newContext() {
      const browser = this;
      return {
        async newPage() {
          return page;
        },
        async close() {
          browser.contextClosed = true;
        },
      };
    },
    async close() {
      this.closed = true;
    },
  };
}

function speedPage(samples) {
  return {
    gotoCalls: [],
    screenshots: [],
    async goto(...args) {
      this.gotoCalls.push(args);
    },
    async evaluate() {
      return samples.shift();
    },
    async screenshot(input) {
      this.screenshots.push(input);
    },
  };
}

function speedBrowser(page) {
  return {
    closed: false,
    async newPage() {
      return page;
    },
    async close() {
      this.closed = true;
    },
  };
}
