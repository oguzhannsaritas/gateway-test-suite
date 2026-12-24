import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

import {
  createJenkinsService,
  JenkinsQueueError,
  JenkinsTimeoutError,
} from '../server/services/jenkins.js';
import { BACKEND_RESULT_PATH, runBackendOnJenkins } from '../server/services/jenkins-backend.js';

const BUILD_URL = 'http://jenkins.test/job/Gateway-TestSuite/buildWithParameters';
const LAST_BUILD_URL = 'http://jenkins.test/job/Gateway-TestSuite/lastBuild/api/json';

function serviceWith(http, overrides = {}) {
  return createJenkinsService({
    buildUrl: BUILD_URL,
    lastBuildUrl: LAST_BUILD_URL,
    user: 'ci-user',
    token: 'ci-token',
    http,
    sleep: async () => {},
    initialDelayMs: 0,
    pollIntervalMs: 0,
    maxAttempts: 3,
    requestTimeoutMs: 3210,
    ...overrides,
  });
}

describe('Jenkins service', () => {
  it('dispatches Backend runs without panel secrets and accepts only the matching result artifact', async () => {
    const scenario = { name: 'staging-smoke', type: 'backend', backendConfig: {} };
    const runId = 'backend-run-1';
    const environmentId = '12345678-1234-1234-1234-123456789abc';
    const build = 'http://jenkins.test/job/Gateway-TestSuite/9/';
    const queue = 'http://jenkins.test/queue/item/7/';
    let artifactRunId = runId;
    const result = { scenario: scenario.name, type: 'backend', status: 'failed', steps: [], logs: [] };
    const jenkinsService = serviceWith({
      async post(_url, body) {
        const params = new URLSearchParams(body);
        assert.equal(params.get('RUN_KIND'), 'backend');
        assert.equal(params.get('BACKEND_CREDENTIAL_ID'), `gts-backend-${environmentId}`);
        assert.deepEqual(JSON.parse(Buffer.from(params.get('SCENARIO_B64'), 'base64')), {
          runId, scenario, variables: [{ key: 'core_url', value: 'https://staging.test' }], secretKeys: ['password'],
        });
        return { status: 201, headers: { location: queue } };
      },
      async get(url, config) {
        if (url === LAST_BUILD_URL) return { data: { id: 8 } };
        if (url === queue + 'api/json') return { data: { executable: { number: 9, url: build } } };
        if (url === build + 'api/json' && config.params.tree === 'building,result') return { data: { building: false, result: 'FAILURE' } };
        if (url === build + 'api/json') return { data: { artifacts: [{ relativePath: BACKEND_RESULT_PATH }] } };
        assert.equal(url, build + 'artifact/' + BACKEND_RESULT_PATH);
        return { data: Buffer.from(JSON.stringify({ runId: artifactRunId, result })) };
      },
    });
    const options = {
      jenkinsService, scenario, environmentId, runId,
      workspace: { environments: { get: async () => ({
        id: environmentId, name: 'Staging',
        variables: [{ key: 'core_url', value: 'https://staging.test' }, { key: 'password', value: 'never-send-this', secret: true }],
      }) } },
    };
    const run = await runBackendOnJenkins(options);
    assert.equal(run.status, 'failed');
    assert.equal(run.jenkinsBuildId, 9);
    assert.equal(run.executor, 'jenkins');
    artifactRunId = 'different-run';
    await assert.rejects(runBackendOnJenkins(options), { code: 'JENKINS_BACKEND_RESULT_MISSING' });
  });

  it('triggers a parameterized build with env-provided basic auth', async () => {
    const calls = [];
    const http = {
      async post(url, data, config) {
        calls.push({ url, data, config });
        return {
          status: 201,
          headers: { location: 'http://jenkins.test/queue/item/7/' },
        };
      },
    };
    const service = serviceWith(http);

    const result = await service.triggerBuild({
      name: 'login-flow.spec.js',
      specSource: 'test("login", () => {});',
    });

    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, BUILD_URL);
    const submitted = new URLSearchParams(calls[0].data);
    assert.equal(submitted.get('TEST_NAME'), 'login-flow');
    assert.deepEqual(calls[0].config.auth, {
      username: 'ci-user',
      password: 'ci-token',
    });
    assert.equal(calls[0].config.timeout, 3210);
    assert.equal(
      Buffer.from(submitted.get('SCENARIO_B64'), 'base64').toString('utf8'),
      'test("login", () => {});',
    );
    assert.equal(calls[0].config.headers['content-type'], 'application/x-www-form-urlencoded');
    assert.equal(calls[0].config.validateStatus(302), true);
    assert.equal(result.queueUrl, 'http://jenkins.test/queue/item/7/');
  });

  it('polls only to the configured bound and throws a typed timeout', async () => {
    const calls = [];
    const sleeps = [];
    const http = {
      async get(url) {
        calls.push(url);
        return { data: 'Building remotely on worker-1' };
      },
    };
    const service = serviceWith(http, {
      pollIntervalMs: 25,
      maxAttempts: 3,
      sleep: async (milliseconds) => sleeps.push(milliseconds),
    });

    await assert.rejects(
      service.waitForJenkinsSuccess(99),
      (error) => error instanceof JenkinsTimeoutError
        && error.code === 'JENKINS_TIMEOUT'
        && /build 99/u.test(error.message),
    );

    assert.equal(calls.length, 3);
    assert.deepEqual(sleeps, [25, 25]);
  });

  it('times out when Jenkins never assigns a build newer than the previous id', async () => {
    const sleeps = [];
    const http = {
      async get(url) {
        assert.equal(url, LAST_BUILD_URL);
        return { data: { id: 12 } };
      },
    };
    const service = serviceWith(http, {
      initialDelayMs: 5,
      pollIntervalMs: 7,
      maxAttempts: 2,
      sleep: async (milliseconds) => sleeps.push(milliseconds),
    });

    await assert.rejects(
      service.waitForNewBuild(12),
      JenkinsTimeoutError,
    );
    assert.deepEqual(sleeps, [5, 7]);
  });

  it('correlates the trigger Location to its exact queue executable and build', async () => {
    let lastBuildCalls = 0;
    let queueCalls = 0;
    const calls = [];
    const http = {
      async post(url) {
        assert.equal(url, BUILD_URL);
        return { status: 201, headers: { location: '/queue/item/7/' } };
      },
      async get(url, config) {
        calls.push({ url, config });
        if (url === LAST_BUILD_URL) {
          lastBuildCalls += 1;
          return { data: { id: 40 } };
        }
        if (url === 'http://jenkins.test/queue/item/7/api/json') {
          queueCalls += 1;
          return queueCalls === 1
            ? { data: { id: 7, why: 'Waiting for an executor' } }
            : {
                data: {
                  id: 7,
                  executable: {
                    number: 42,
                    url: 'http://jenkins.test/job/Gateway-TestSuite/42/',
                  },
                },
              };
        }
        if (url === 'http://jenkins.test/job/Gateway-TestSuite/42/consoleText') {
          return { data: 'Finished: SUCCESS' };
        }
        if (url === 'http://jenkins.test/job/Gateway-TestSuite/42/api/json') {
          return { data: { artifacts: [] } };
        }
        throw new Error(`Unexpected URL: ${url}`);
      },
    };
    const service = serviceWith(http);

    const result = await service.run({ name: 'login-flow' });

    assert.equal(result.buildId, 42);
    assert.equal(result.buildUrl, 'http://jenkins.test/job/Gateway-TestSuite/42/');
    assert.equal(result.queueUrl, 'http://jenkins.test/queue/item/7/');
    assert.equal(result.correlation, 'queue');
    assert.equal(result.success, true);
    assert.equal(lastBuildCalls, 1, 'lastBuild is only a pre-trigger fallback snapshot');
    assert.equal(queueCalls, 2);
    assert.deepEqual(result.artifacts.manifest.files, []);
    assert.ok(calls.some(({ url }) => url.endsWith('/42/consoleText')));
    assert.ok(calls.some(({ url }) => url.endsWith('/42/api/json')));
  });

  it('never falls back to lastBuild when an exact queue item is cancelled', async () => {
    const http = {
      async get(url) {
        assert.equal(url, 'http://jenkins.test/queue/item/9/api/json');
        return { data: { id: 9, cancelled: true } };
      },
    };
    const service = serviceWith(http);

    await assert.rejects(
      service.waitForQueueBuild('/queue/item/9/'),
      (error) => error instanceof JenkinsQueueError
        && error.code === 'JENKINS_QUEUE_CANCELLED',
    );
  });

  it('marks post-trigger correlation errors so auto mode cannot launch a duplicate local run', async () => {
    const http = {
      async post(url) {
        assert.equal(url, BUILD_URL);
        return { status: 201, headers: { location: '/queue/item/12/' } };
      },
      async get(url) {
        if (url === LAST_BUILD_URL) return { data: { id: 8 } };
        if (url === 'http://jenkins.test/queue/item/12/api/json') {
          return { data: { id: 12, cancelled: true } };
        }
        throw new Error(`Unexpected URL: ${url}`);
      },
    };
    const service = serviceWith(http);

    await assert.rejects(
      service.run({ name: 'login-flow' }),
      (error) => error instanceof JenkinsQueueError
        && error.jenkinsTriggered === true
        && error.statusCode === 502
        && error.queueUrl === 'http://jenkins.test/queue/item/12/',
    );
  });

  it('retries transient errors against the same exact queue item', async () => {
    let attempts = 0;
    const sleeps = [];
    const http = {
      async get(url) {
        assert.equal(url, 'http://jenkins.test/queue/item/10/api/json');
        attempts += 1;
        if (attempts === 1) throw new Error('temporary proxy error');
        return {
          data: {
            executable: {
              number: 23,
              url: 'http://jenkins.test/job/Gateway-TestSuite/23/',
            },
          },
        };
      },
    };
    const service = serviceWith(http, {
      pollIntervalMs: 15,
      sleep: async (milliseconds) => sleeps.push(milliseconds),
    });

    const result = await service.waitForQueueBuild('/queue/item/10/');

    assert.equal(result.buildId, 23);
    assert.equal(result.correlation, 'queue');
    assert.deepEqual(sleeps, [15]);
  });

  it('uses the documented lastBuild fallback only when Location is absent', async () => {
    let lastBuildCalls = 0;
    const http = {
      async post(url) {
        assert.equal(url, BUILD_URL);
        return { status: 201, headers: {} };
      },
      async get(url) {
        if (url === LAST_BUILD_URL) {
          lastBuildCalls += 1;
          if (lastBuildCalls === 1) return { data: { id: 12 } };
          if (lastBuildCalls === 2) {
            return {
              data: {
                id: 13,
                actions: [{ parameters: [{ name: 'TEST_NAME', value: 'another-flow' }] }],
              },
            };
          }
          return {
            data: {
              id: 14,
              actions: [{ parameters: [{ name: 'TEST_NAME', value: 'login-flow' }] }],
            },
          };
        }
        if (url === 'http://jenkins.test/job/Gateway-TestSuite/14/consoleText') {
          return { data: 'Finished: SUCCESS' };
        }
        if (url === 'http://jenkins.test/job/Gateway-TestSuite/14/api/json') {
          return { data: { artifacts: [] } };
        }
        throw new Error(`Unexpected URL: ${url}`);
      },
    };
    const service = serviceWith(http);

    const result = await service.run({ name: 'login-flow' });

    assert.equal(result.buildId, 14);
    assert.equal(result.queueUrl, null);
    assert.equal(result.correlation, 'lastBuild-fallback');
    assert.equal(lastBuildCalls, 3);
  });

  it('recovers a lost trigger response by exact RUN_ID without submitting twice', async () => {
    let posts = 0;
    const service = serviceWith({
      async post() { posts++; throw Object.assign(new Error('response lost'), { code: 'ECONNRESET' }); },
      async get(url) {
        if (url === LAST_BUILD_URL) return { data: { id: 20 } };
        if (url.endsWith('/Gateway-TestSuite/api/json')) return { data: { builds: [
          { number: 22, actions: [{ parameters: [{ name: 'RUN_ID', value: 'another' }] }] },
          { number: 21, actions: [{ parameters: [{ name: 'RUN_ID', value: 'mine' }] }] },
        ] } };
        if (url.endsWith('/21/consoleText')) return { data: 'Finished: SUCCESS' };
        if (url.endsWith('/21/api/json')) return { data: { artifacts: [] } };
        throw new Error('Unexpected URL: ' + url);
      },
    });
    const result = await service.run({ name: 'example', runId: 'mine' });
    assert.equal(result.buildId, 21);
    assert.equal(result.correlation, 'run-id');
    assert.equal(posts, 1);
  });

  it('lists and downloads only bounded safe JSON, image, and WebM artifacts', async () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01]);
    const webm = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x01]);
    const manifest = Buffer.from(JSON.stringify({ runId: 'run-42', status: 'passed' }));
    const calls = [];
    const http = {
      async get(url, config) {
        calls.push({ url, config });
        if (url === 'http://jenkins.test/job/Gateway-TestSuite/42/api/json') {
          return {
            data: {
              artifacts: [
                { relativePath: 'results/run-manifest.json', fileName: 'run-manifest.json' },
                { relativePath: 'screenshots/login shot.png', fileName: 'login shot.png' },
                { relativePath: 'videos/run.webm', fileName: 'run.webm' },
                { relativePath: '../secret.json', fileName: 'secret.json' },
                { relativePath: 'report/index.html', fileName: 'index.html' },
              ],
            },
          };
        }
        if (url.endsWith('/artifact/results/run-manifest.json')) return { data: manifest, headers: {} };
        if (url.endsWith('/artifact/screenshots/login%20shot.png')) return { data: png, headers: {} };
        if (url.endsWith('/artifact/videos/run.webm')) return { data: webm, headers: {} };
        throw new Error(`Unexpected URL: ${url}`);
      },
    };
    const service = serviceWith(http, {
      maxArtifactFileBytes: 1_024,
      maxArtifactTotalBytes: 2_048,
    });

    const result = await service.downloadArtifacts(42);

    assert.equal(result.files.length, 3);
    assert.equal(result.json[0].json.runId, 'run-42');
    assert.equal(result.screenshots.length, 1);
    assert.equal(result.videos.length, 1);
    assert.ok(Buffer.isBuffer(result.screenshots[0].data));
    assert.equal(result.manifest.files.length, 3);
    assert.equal(result.manifest.skipped.length, 2);
    assert.equal(JSON.stringify(result.manifest).includes('"type":"Buffer"'), false);
    for (const call of calls) {
      assert.deepEqual(call.config.auth, { username: 'ci-user', password: 'ci-token' });
    }
    const binaryCalls = calls.filter(({ config }) => config.responseType === 'arraybuffer');
    assert.equal(binaryCalls.length, 3);
    assert.ok(binaryCalls.every(({ config }) => config.maxContentLength <= 1_024));
  });

  it('rejects spoofed and oversized artifact bodies without exposing their bytes', async () => {
    let artifactCall = 0;
    const http = {
      async get(url) {
        if (url.endsWith('/api/json')) {
          return {
            data: {
              artifacts: [
                { relativePath: 'screenshots/spoofed.png' },
                { relativePath: 'screenshots/large.png' },
              ],
            },
          };
        }
        artifactCall += 1;
        if (artifactCall === 1) return { data: Buffer.from('notpng'), headers: {} };
        return {
          data: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0xff]),
          headers: {},
        };
      },
    };
    const service = serviceWith(http, {
      maxArtifactFileBytes: 8,
      maxArtifactTotalBytes: 16,
    });

    const result = await service.downloadArtifacts(5);

    assert.deepEqual(result.files, []);
    assert.deepEqual(
      result.manifest.skipped.map((item) => item.reason),
      ['content-signature-mismatch', 'file-size-limit'],
    );
    assert.equal(JSON.stringify(result.manifest).includes('not png'), false);
  });

  it('returns exact build completion when artifact retrieval fails', async () => {
    const http = {
      async post(url) {
        assert.equal(url, BUILD_URL);
        return { status: 201, headers: { location: '/queue/item/11/' } };
      },
      async get(url) {
        if (url === LAST_BUILD_URL) return { data: { id: 4 } };
        if (url.endsWith('/queue/item/11/api/json')) {
          return {
            data: {
              executable: { number: 5, url: 'http://jenkins.test/job/Gateway-TestSuite/5/' },
            },
          };
        }
        if (url.endsWith('/5/consoleText')) return { data: 'Finished: SUCCESS' };
        if (url.endsWith('/5/api/json')) throw new Error('artifact store unavailable');
        throw new Error(`Unexpected URL: ${url}`);
      },
    };
    const service = serviceWith(http);

    const result = await service.run({ name: 'login-flow' });

    assert.equal(result.status, 'passed');
    assert.equal(result.buildId, 5);
    assert.equal(result.artifacts.manifest.files.length, 0);
    assert.equal(result.artifacts.manifest.skipped[0].reason, 'artifact-retrieval-failed');
    assert.match(result.artifacts.manifest.error, /artifact store unavailable/u);
  });
});

describe('Jenkinsfile', () => {
  it('declares the same parameters as the job that the container installation creates', () => {
    const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
    const declared = [...read('Jenkinsfile').matchAll(/^ {4}(string|text|choice)\(name: '(\w+)'/gmu)].map((match) => `${match[1]} ${match[2]}`);
    const created = [...read('docker/jenkins-init.groovy').matchAll(/new (\w+)ParameterDefinition\('(\w+)'/gu)].map((match) => `${match[1].toLowerCase()} ${match[2]}`);
    assert.ok(declared.length > 0);
    assert.deepEqual(created, declared);
  });

  // Jenkins leaves parameters with an empty value out of the shell environment.
  it('prepares a workspace checked out from SCM, where no source folder is sent', () => {
    const jenkinsfile = readFileSync(new URL('../Jenkinsfile', import.meta.url), 'utf8');
    const script = jenkinsfile.match(/def prepareWorkspace\(\)[\s\S]*?sh '''([\s\S]*?)'''/u)[1];
    const workspace = mkdtempSync(path.join(tmpdir(), 'gts-jenkinsfile-'));
    try {
      mkdirSync(path.join(workspace, 'screenshots'));
      const result = spawnSync('/bin/sh', ['-c', script], { cwd: workspace, env: { PATH: process.env.PATH }, encoding: 'utf8' });
      assert.equal(result.status, 0, result.stderr);
      assert.equal(existsSync(path.join(workspace, 'screenshots')), false);
    } finally {
      rmSync(workspace, { recursive: true, force: true });
    }
  });
});
