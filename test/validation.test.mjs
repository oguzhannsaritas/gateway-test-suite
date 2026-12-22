import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, it } from 'node:test';

import {
  ValidationError,
  canonicalScenarioName,
  resolveInside,
  validateApiObservation,
  validateScenario,
  validateScenarioName,
  validateUrl,
} from '../server/utils/validation.js';

describe('mixed scenario validation', () => {
  it('keeps UI, API, and system items in their authored order', () => {
    const scenario = validateScenario({
      name: 'mixed-flow',
      type: 'mixed',
      flow: [
        { id: 'open', kind: 'e2e', step: { testButton: 'Goto URL', selectedStep: 'https://example.test' } },
        { id: 'health', kind: 'api', request: { method: 'get', url: 'https://api.example.test/health' } },
        { id: 'ready', kind: 'system', check: { name: 'ready', url: 'https://api.example.test/ready' } },
      ],
    });

    assert.deepEqual(scenario.flow.map((item) => item.kind), ['e2e', 'api', 'system']);
    assert.equal(scenario.flow[1].request.method, 'GET');
    assert.equal(scenario.steps.length, 1);
  });

  it('normalizes passive API observations without accepting request bodies', () => {
    const observation = validateApiObservation({
      method: 'post',
      url: 'https://api.example.test/login',
      dataSource: 'request',
      timeoutMs: '2500',
    });

    assert.equal(observation.method, 'POST');
    assert.equal(observation.url, 'https://api.example.test/login');
    assert.equal(observation.capture, 'payload');
    assert.equal(observation.timeoutMs, 2_500);
    assert.equal(observation.lookbackMs, 30_000);

    const scenario = validateScenario({
      name: 'observe-login',
      type: 'mixed',
      flow: [
        { id: 'open', kind: 'e2e', step: { testButton: 'Goto URL', selectedStep: 'https://example.test' } },
        { id: 'inspect', kind: 'api-observe', observation },
      ],
    });
    assert.equal(scenario.flow[1].kind, 'api-observe');
    assert.equal(scenario.flow[1].observation.capture, 'payload');
  });

  it('returns an allowlisted API observation contract and drops request material', () => {
    const observation = validateApiObservation({
      method: 'post',
      url: 'https://api.example.test/login',
      capture: 'response',
      timeoutMs: 2_000,
      lookbackMs: 5_000,
      headers: { authorization: 'Bearer secret' },
      body: { password: 'secret' },
      arbitrary: 'must-not-survive',
    });

    assert.deepEqual(observation, {
      method: 'POST',
      url: 'https://api.example.test/login',
      capture: 'response',
      timeoutMs: 2_000,
      lookbackMs: 5_000,
    });
  });

  it('requires every passive API observation to have a preceding browser step', () => {
    const observation = {
      method: 'POST',
      url: 'https://api.example.test/login',
      capture: 'response',
    };

    assert.throws(() => validateScenario({
      name: 'observer-first',
      type: 'mixed',
      flow: [
        { id: 'inspect', kind: 'api-observe', observation },
        { id: 'open', kind: 'e2e', step: { testButton: 'Goto URL', selectedStep: 'https://example.test' } },
      ],
    }), /api-observe must follow an e2e item/u);

    assert.throws(() => validateScenario({
      name: 'api-before-observer',
      type: 'mixed',
      flow: [
        { id: 'health', kind: 'api', request: { method: 'GET', url: 'https://api.example.test/health' } },
        { id: 'inspect', kind: 'api-observe', observation },
      ],
    }), /api-observe must follow an e2e item/u);
  });

  it('rejects invalid API observation methods, capture targets and timing', () => {
    assert.throws(() => validateApiObservation({ method: 'TRACE', url: 'https://example.test' }), ValidationError);
    assert.throws(() => validateApiObservation({ url: 'https://example.test', capture: 'headers' }), ValidationError);
    assert.throws(() => validateApiObservation({ url: 'https://example.test', timeoutMs: 0 }), ValidationError);
  });

  it('rejects an empty or unsupported mixed flow', () => {
    assert.throws(() => validateScenario({ name: 'empty', type: 'mixed', flow: [] }), ValidationError);
    assert.throws(() => validateScenario({
      name: 'unknown', type: 'mixed', flow: [{ kind: 'database' }],
    }), ValidationError);
  });
});

describe('scenario name and storage path security', () => {
  it('accepts portable names and canonicalizes a .spec.js suffix', () => {
    assert.equal(validateScenarioName('login-akisi_2026.07'), 'login-akisi_2026.07');
    assert.equal(canonicalScenarioName('login-akisi.spec.js'), 'login-akisi');
    assert.equal(validateScenarioName('login-akisi.spec.js'), 'login-akisi');
  });

  for (const unsafeName of [
    '',
    '.',
    '..',
    '../escape',
    '..\\escape',
    'nested/escape',
    '/tmp/escape',
    'C:\\escape',
    'name\u0000.spec.js',
    'CON',
    'LPT1.txt',
  ]) {
    it(`rejects unsafe scenario name ${JSON.stringify(unsafeName)}`, () => {
      assert.throws(
        () => validateScenarioName(unsafeName),
        (error) => error instanceof ValidationError && error.statusCode === 400,
      );
    });
  }

  it('resolves ordinary paths inside the configured root', () => {
    const root = path.resolve('/tmp/gateway-testsuite-data');
    assert.equal(
      resolveInside(root, 'tests', 'login.spec.js'),
      path.join(root, 'tests', 'login.spec.js'),
    );
  });

  for (const segments of [
    ['..', 'escape.spec.js'],
    ['tests', '..', '..', 'escape.spec.js'],
    ['/tmp', 'escape.spec.js'],
  ]) {
    it(`prevents resolved path escape via ${JSON.stringify(segments)}`, () => {
      assert.throws(
        () => resolveInside('/tmp/gateway-testsuite-data', ...segments),
        ValidationError,
      );
    });
  }
});

describe('URL validation', () => {
  it('accepts only absolute HTTP and HTTPS URLs', () => {
    assert.equal(validateUrl('https://example.test/path'), 'https://example.test/path');
    assert.equal(validateUrl('http://localhost:3000'), 'http://localhost:3000/');
  });

  for (const unsafeUrl of [
    '',
    '/relative/path',
    'javascript:alert(1)',
    'data:text/html,test',
    'file:///etc/passwd',
    'ftp://example.test/file',
    'https://example.test/\u0000',
  ]) {
    it(`rejects unsafe URL ${JSON.stringify(unsafeUrl)}`, () => {
      assert.throws(() => validateUrl(unsafeUrl), ValidationError);
    });
  }
});
