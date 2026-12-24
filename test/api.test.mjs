import assert from 'node:assert/strict';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, describe, it } from 'node:test';

import { createApp } from '../server/server.js';
import { statusesFromLifecycleLogs } from '../server/services/runs.js';
import { hashPassword } from '../server/services/security.js';
import { createAccountService } from '../server/services/accounts.js';
import { createCollections } from '../server/storage/collection.js';

process.env.MONGODB_DISABLED = 'true';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

/** Engine double: writes one screenshot per step so media ingestion is real. */
function fakeExecutor() {
  return {
    async execute(scenario, { rootDir, onLog }) {
      const directory = path.join(rootDir, 'screenshots', scenario.name);
      await fs.mkdir(directory, { recursive: true });
      const logs = [];
      const log = (level, message) => { const entry = { timestamp: new Date().toISOString(), level, message }; logs.push(entry); onLog?.(entry); };
      log('info', `🚀 Test başladı: ${scenario.name}`);
      const steps = [];
      for (const [index, step] of scenario.steps.entries()) {
        const number = String(index + 1).padStart(2, '0');
        log('info', `▶️ Adım ${number} başladı: ${step.testButton}`);
        const file = path.join(directory, `step-${index + 1}-passed.png`);
        await fs.writeFile(file, PNG);
        const screenshot = path.relative(rootDir, file).split(path.sep).join('/');
        steps.push({ stepId: step.id, testButton: step.testButton, selectedStep: step.selectedStep, value: '', status: 'passed', screenshot, error: null, durationMs: 1 });
        log('success', `✅ Adım ${number} tamamlandı: ${step.testButton}`);
      }
      return {
        runId: 'engine-run',
        scenario: scenario.name,
        type: scenario.type,
        executor: 'local',
        status: 'passed',
        startedAt: new Date().toISOString(),
        finishedAt: new Date().toISOString(),
        steps,
        logs,
        artifacts: { screenshots: steps.map((step) => step.screenshot), videos: [] },
      };
    },
  };
}

function fakeSlack() {
  const shared = [];
  return {
    shared,
    async verify({ token, channelId }) {
      if (token !== 'xoxb-valid') throw Object.assign(new Error('Slack token geçersiz.'), { statusCode: 502 });
      return { teamName: 'Team', botName: 'bot', channelName: channelId === 'C0000001' ? 'qa-results' : null };
    },
    async shareRun(payload) {
      shared.push(payload);
      return { ts: '1.1', channel: payload.channelId, files: payload.files.length };
    },
    async sendTestMessage() { return { success: true }; },
  };
}

describe('HTTP API', () => {
  let base;
  let slack;
  let call;
  let register;
  const systemPassword = 'system-only-fixture';

  beforeEach(async (context) => {
    const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), 'gts-api-'));
    slack = fakeSlack();
    const app = createApp({
      rootDir,
      executor: fakeExecutor(),
      jenkinsService: { configured: false },
      slack,
      runnerMode: 'local',
      clientDir: null,
      appSecret: 'test-secret',
      systemAdminPasswordHash: await hashPassword(systemPassword),
      recorders: { forUser: () => ({ status: () => ({ running: false }) }), stopAll: async () => {} },
    });
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    base = `http://127.0.0.1:${server.address().port}`;
    call = async (method, url, { body, token, workspace } = {}) => {
      const response = await fetch(base + url, {
        method,
        headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(workspace ? { 'x-admin-workspace': workspace } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await response.text();
      let json = null;
      try { json = JSON.parse(text); } catch { /* binary or empty */ }
      return { status: response.status, json, text, headers: response.headers };
    };
    register = async (username, extra = {}) => (await call('POST', '/api/auth/register', {
      body: { username, password: 'correct-horse', ...extra },
    })).json;
    context.after(async () => {
      await new Promise((resolve) => server.close(resolve));
      await fs.rm(rootDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    });
  });

  const scenario = (name = 'login-flow') => ({
    name,
    type: 'e2e',
    steps: [
      { id: 'open', testButton: 'Goto URL', selectedStep: 'https://app.test/' },
      { id: 'go', testButton: 'Click Button', selectedStep: '//button' },
    ],
  });

  it('allows exactly the configured system admin to inspect and change explicitly selected workspaces', async () => {
    const alice = await register('alice', { systemAdmin: true, role: 'admin' });
    const bob = await register('bob');
    for (const username of ['AdminGateway', 'Admin Gateway', 'admin-gateway', 'ADMİN.GATEWAY']) {
      const reserved = await call('POST', '/api/auth/register', { body: { username, password: systemPassword } });
      assert.equal(reserved.json.code, 'USERNAME_RESERVED', username);
    }
    assert.equal((await call('GET', '/api/admin/directory', { token: alice.token })).status, 403);
    assert.equal((await call('GET', '/api/tests', { token: alice.token, workspace: bob.workspace.id })).status, 403);
    for (const body of [{ username: 'AdminGateway', password: 'wrong' }, { username: 'Admin Gateway', password: systemPassword }]) {
      assert.equal((await call('POST', '/api/auth/login', { body })).status, 401, body.username);
    }
    const { json: admin } = await call('POST', '/api/auth/login', { body: { username: 'AdminGateway', password: systemPassword } });
    const { token } = admin;
    assert.deepEqual([admin.user.username, admin.user.displayName], ['admingateway', 'AdminGateway']);
    assert.equal(admin.permissions.systemAdmin, true);
    assert.equal((await call('GET', '/api/auth/me', { token })).json.permissions.systemAdmin, true);
    assert.equal((await call('GET', '/api/tests', { token })).json.code, 'ADMIN_WORKSPACE_REQUIRED');
    assert.equal((await call('GET', '/api/tests', { token, workspace: 'no-such-workspace' })).status, 404);
    assert.equal((await call('GET', '/api/account/members', { token, workspace: alice.workspace.id })).status, 403);

    for (const user of [alice, bob]) {
      assert.equal((await call('POST', '/api/tests', { token: user.token, body: scenario() })).status, 201);
      assert.equal((await call('POST', '/api/runs', { token: user.token, body: { name: 'login-flow' } })).status, 200);
    }
    const { json: summary } = await call('GET', '/api/admin/overview', { token });
    assert.deepEqual(summary.users.map(({ username, savedTests, runs }) => [username, savedTests, runs.total]), [['alice', 1, 1], ['bob', 1, 1]]);
    assert.equal(summary.totals.runs, 2);
    assert.equal((await call('GET', '/api/admin/tests?page=1', { token })).json.entries.length, 2);
    const { json: history } = await call('GET', `/api/admin/runs?workspace=${alice.workspace.id}`, { token });
    assert.equal(history.total, 1);
    const runUrl = `/api/runs/${history.entries[0].runId}`;
    const result = await call('GET', runUrl, { token, workspace: alice.workspace.id });
    assert.equal(result.json.startedBy, 'alice');
    assert.equal((await call('GET', runUrl, { token, workspace: bob.workspace.id })).status, 404);
    const screenshot = result.json.artifacts.screenshots[0];
    assert.equal((await call('GET', screenshot, { token, workspace: alice.workspace.id })).status, 200);
    assert.equal((await call('GET', screenshot, { token, workspace: bob.workspace.id })).status, 404);
    const changed = scenario();
    changed.steps[0].selectedStep = 'https://edited.test/';
    assert.equal((await call('POST', '/api/tests', { token, workspace: alice.workspace.id, body: changed })).status, 201);
    assert.equal((await call('GET', '/api/tests/login-flow', { token: bob.token })).json.steps[0].selectedStep, 'https://app.test/');
    assert.equal((await call('DELETE', '/api/tests/login-flow', { token, workspace: alice.workspace.id })).json.deleted, true);
    assert.equal((await call('GET', '/api/tests/login-flow', { token: bob.token })).status, 200);
    assert.equal((await call('GET', runUrl, { token, workspace: alice.workspace.id })).status, 200);
  });

  it('exposes health and public config but guards everything else', async () => {
    assert.equal((await call('GET', '/api/health')).json.service, 'Gateway-TestSuite');
    const config = (await call('GET', '/api/config')).json;
    assert.deepEqual([config.name, config.registrationOpen, config.storage], ['Gateway-TestSuite', true, 'filesystem']);
    for (const url of ['/api/tests', '/api/runs', '/api/media', '/api/account/members', '/api/auth/me']) {
      assert.equal((await call('GET', url)).status, 401, url);
    }
    assert.equal((await call('GET', '/api/tests', { token: 'forged' })).status, 401);
  });

  it('registers, signs in, changes the password and signs out', async () => {
    const created = await register('Alice', { displayName: 'Alice A' });
    assert.equal(created.user.username, 'alice');
    assert.equal(created.workspace.role, 'owner');
    assert.equal(created.permissions.canWrite, true);
    assert.equal('passwordHash' in created.user, false);

    assert.equal((await call('POST', '/api/auth/register', { body: { username: 'alice', password: 'correct-horse' } })).status, 409);
    assert.equal((await call('POST', '/api/auth/register', { body: { username: 'x', password: 'correct-horse' } })).status, 400);
    assert.equal((await call('POST', '/api/auth/register', { body: { username: 'carol', password: 'short' } })).status, 400);
    assert.equal((await call('POST', '/api/auth/login', { body: { username: 'alice', password: 'wrong' } })).status, 401);

    const second = (await call('POST', '/api/auth/login', { body: { username: 'ALICE', password: 'correct-horse' } })).json;
    assert.equal((await call('POST', '/api/account/password', {
      token: second.token,
      body: { currentPassword: 'nope', newPassword: 'another-secret' },
    })).status, 400);
    assert.equal((await call('POST', '/api/account/password', {
      token: second.token,
      body: { currentPassword: 'correct-horse', newPassword: 'another-secret' },
    })).status, 200);
    // Other sessions are revoked; the one that changed the password survives.
    assert.equal((await call('GET', '/api/auth/me', { token: created.token })).status, 401);
    assert.equal((await call('GET', '/api/auth/me', { token: second.token })).status, 200);
    assert.equal((await call('POST', '/api/auth/login', { body: { username: 'alice', password: 'another-secret' } })).status, 200);

    assert.equal((await call('POST', '/api/auth/logout', { token: second.token })).status, 200);
    assert.equal((await call('GET', '/api/auth/me', { token: second.token })).status, 401);
  });

  it('isolates scenarios, runs, media and notifications between accounts', async () => {
    const alice = await register('alice');
    const bob = await register('bob');

    assert.equal((await call('POST', '/api/tests', { token: alice.token, body: scenario() })).status, 201);
    const run = await call('POST', '/api/runs', { token: alice.token, body: { name: 'login-flow' } });
    assert.equal(run.status, 200);
    assert.equal(run.json.status, 'passed');
    assert.equal(run.json.startedBy, 'alice');
    assert.match(run.json.artifacts.screenshots[0], /^\/api\/media\/image\//u);
    assert.equal(run.json.steps[0].screenshot, run.json.artifacts.screenshots[0]);

    assert.deepEqual((await call('GET', '/api/tests', { token: bob.token })).json, []);
    assert.equal((await call('GET', '/api/tests/login-flow', { token: bob.token })).status, 404);
    assert.deepEqual((await call('GET', '/api/runs', { token: bob.token })).json, []);
    assert.deepEqual((await call('GET', '/api/media', { token: bob.token })).json, []);
    assert.deepEqual((await call('GET', '/api/notifications', { token: bob.token })).json, []);
    assert.equal((await call('GET', `/api/runs/${run.json.runId}`, { token: bob.token })).status, 404);
    assert.equal((await call('GET', run.json.artifacts.screenshots[0], { token: bob.token })).status, 404);
    assert.equal((await call('POST', '/api/runs', { token: bob.token, body: { name: 'login-flow' } })).status, 404);

    const image = await fetch(base + run.json.artifacts.screenshots[0], { headers: { authorization: `Bearer ${alice.token}` } });
    assert.equal(image.status, 200);
    assert.equal(image.headers.get('content-type'), 'image/png');
    assert.deepEqual(Buffer.from(await image.arrayBuffer()), PNG);

    assert.equal((await call('GET', '/api/dashboard/today', { token: alice.token })).json.total, 1);
    assert.equal((await call('GET', '/api/dashboard/today', { token: bob.token })).json.total, 0);
    assert.equal((await call('GET', '/api/notifications', { token: alice.token })).json[0].runId, run.json.runId);
  });

  it('accepts a tracked run once and exposes its plan, status and exact result to a refreshed client', async () => {
    const alice = await register('alice');
    const bob = await register('bob');
    await call('POST', '/api/tests', { token: alice.token, body: scenario() });
    const accepted = await call('POST', '/api/runs?follow=true', { token: alice.token, body: { name: 'login-flow' } });
    assert.equal(accepted.status, 202);
    const { runId } = accepted.json;
    assert.ok(runId);
    const path = '/api/runs/active?name=login-flow&plan=true';
    const state = (await call('GET', path, { token: alice.token })).json;
    assert.equal(state.runId, runId);
    assert.deepEqual(state.scenario.steps.map((step) => step.id), ['open', scenario().steps[1].id]);
    assert.equal((await call('GET', path, { token: bob.token })).json.runId, undefined);
    let result;
    for (let attempt = 0; attempt < 100; attempt++) {
      result = await call('GET', `/api/runs/${runId}`, { token: alice.token });
      if (result.status === 200) break;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.equal(result.status, 200);
    assert.equal(result.json.status, 'passed');
    assert.equal((await call('GET', '/api/runs', { token: alice.token })).json.length, 1);
  });

  it('reports live progress and deletes media one by one or in bulk', async () => {
    const alice = await register('alice');
    await call('POST', '/api/tests', { token: alice.token, body: scenario() });
    const idle = (await call('GET', '/api/runs/active?name=login-flow', { token: alice.token })).json;
    assert.equal(idle.active, false);

    const run = (await call('POST', '/api/runs', { token: alice.token, body: { name: 'login-flow' } })).json;
    const finished = (await call('GET', '/api/runs/active?name=login-flow', { token: alice.token })).json;
    assert.equal(finished.active, false);
    assert.equal(finished.status, 'passed');
    assert.deepEqual(finished.stepStatuses, ['passed', 'passed']);
    assert.equal(finished.runId, run.runId);

    const archive = (await call('GET', '/api/media', { token: alice.token })).json;
    const items = archive[0].artifacts.screenshots.map((entry) => ({ kind: 'image', id: entry.id }));
    assert.equal(items.length, 2);
    assert.equal(archive[0].artifacts.screenshots[0].stepLabel, 'Adım 01');

    assert.equal((await call('POST', '/api/media/delete', { token: alice.token, body: { items: [] } })).status, 400);
    const removed = (await call('POST', '/api/media/delete', {
      token: alice.token,
      body: { items: [...items, { kind: 'image', id: 'does-not-exist' }] },
    })).json;
    assert.deepEqual([removed.deleted, removed.requested], [2, 3]);
    assert.deepEqual((await call('GET', '/api/media', { token: alice.token })).json, []);
    const stored = (await call('GET', `/api/runs/${run.runId}`, { token: alice.token })).json;
    assert.deepEqual(stored.artifacts.screenshots, []);
    assert.deepEqual(stored.steps.map((step) => step.screenshot), [null, null]);
  });

  it('invites members with roles and enforces read-only access for visitors', async () => {
    const alice = await register('alice');
    const bob = await register('bob');
    await call('POST', '/api/tests', { token: alice.token, body: scenario() });

    assert.equal((await call('POST', '/api/account/invites', { token: alice.token, body: { role: 'owner' } })).status, 400);
    const invite = (await call('POST', '/api/account/invites', { token: alice.token, body: { role: 'visitor', username: 'bob' } })).json;
    const pending = (await call('GET', '/api/account/invitations', { token: bob.token })).json;
    assert.equal(pending[0].role, 'visitor');
    const joined = (await call('POST', '/api/account/invitations/accept', { token: bob.token, body: { id: pending[0].id } })).json;
    assert.equal(joined.workspace.role, 'visitor');
    assert.equal(joined.permissions.canWrite, false);
    assert.equal(joined.workspaces.length, 2);

    assert.equal((await call('GET', '/api/tests', { token: bob.token })).json.length, 1);
    assert.equal((await call('POST', '/api/tests', { token: bob.token, body: scenario('mine') })).status, 403);
    assert.equal((await call('DELETE', '/api/tests/login-flow', { token: bob.token })).status, 403);
    assert.equal((await call('POST', '/api/runs', { token: bob.token, body: { name: 'login-flow' } })).status, 403);
    assert.equal((await call('POST', '/api/account/invites', { token: bob.token, body: { role: 'visitor' } })).status, 403);

    // Promotion grants write access; the owner's own role is immutable.
    const members = (await call('PATCH', `/api/account/members/${bob.user.id}`, { token: alice.token, body: { role: 'admin' } })).json;
    assert.equal(members.find((member) => member.username === 'bob').role, 'admin');
    assert.equal((await call('POST', '/api/tests', { token: bob.token, body: scenario('by-bob') })).status, 201);
    assert.equal((await call('PATCH', `/api/account/members/${alice.user.id}`, { token: bob.token, body: { role: 'visitor' } })).status, 400);

    // Switching back shows only the user's own (empty) workspace.
    const own = (await call('POST', '/api/auth/workspace', { token: bob.token, body: { workspaceId: bob.user.id } })).json;
    assert.equal(own.workspace.role, 'owner');
    assert.deepEqual((await call('GET', '/api/tests', { token: bob.token })).json, []);
    assert.equal((await call('POST', '/api/auth/workspace', { token: bob.token, body: { workspaceId: 'someone-else' } })).status, 403);

    // Removal revokes access immediately.
    await call('POST', '/api/auth/workspace', { token: bob.token, body: { workspaceId: alice.user.id } });
    await call('DELETE', `/api/account/members/${bob.user.id}`, { token: alice.token });
    assert.deepEqual((await call('GET', '/api/tests', { token: bob.token })).json, []);
    assert.equal(invite.code.length > 10, true);
  });

  it('lets an invite link register a new member and closes open registration', async () => {
    const alice = await register('alice');
    const invite = (await call('POST', '/api/account/invites', { token: alice.token, body: { role: 'admin' } })).json;
    const preview = (await call('GET', `/api/auth/invite/${invite.code}`)).json;
    assert.equal(preview.role, 'admin');
    assert.match(preview.workspaceName, /alice/u);

    const carol = await register('carol', { inviteCode: invite.code });
    assert.equal(carol.workspace.id, alice.user.id);
    assert.equal(carol.workspace.role, 'admin');
    assert.equal((await call('GET', `/api/auth/invite/${invite.code}`)).status, 404);
    assert.equal((await call('POST', '/api/auth/register', {
      body: { username: 'dave', password: 'correct-horse', inviteCode: invite.code },
    })).status, 400);

    const revoked = (await call('POST', '/api/account/invites', { token: alice.token, body: { role: 'visitor' } })).json;
    await call('DELETE', `/api/account/invites/${revoked.id}`, { token: alice.token });
    assert.equal((await call('GET', `/api/auth/invite/${revoked.code}`)).status, 404);
  });

  it('keeps automation, notifications and invites bound to the member who owns them', async () => {
    const alice = await register('alice');
    const bob = await register('bob');
    await call('POST', '/api/account/invites', { token: alice.token, body: { role: 'admin', username: 'bob' } });
    const pending = (await call('GET', '/api/account/invitations', { token: bob.token })).json;
    await call('POST', '/api/account/invitations/accept', { token: bob.token, body: { id: pending[0].id } });

    // An admin cannot plant automation that runs on another member's GitHub and Slack.
    const planted = { ...scenario('planted'), automation: { enabled: true, userId: alice.user.id, branches: ['main'], slack: { enabled: true, logs: true } } };
    assert.equal((await call('POST', '/api/tests', { token: bob.token, body: planted })).status, 201);
    assert.equal((await call('GET', '/api/tests/planted', { token: bob.token })).json.automation, undefined);

    // An invite outlives nobody's rights: removing its creator revokes it.
    const kept = (await call('POST', '/api/account/invites', { token: bob.token, body: { role: 'admin' } })).json;
    assert.equal((await call('GET', `/api/auth/invite/${kept.code}`)).status, 200);
    await call('DELETE', `/api/account/members/${bob.user.id}`, { token: alice.token });
    assert.equal((await call('GET', `/api/auth/invite/${kept.code}`)).status, 404);

    // Visitors cannot clear workspace notifications or make the server fetch URLs.
    await call('POST', '/api/account/invites', { token: alice.token, body: { role: 'visitor', username: 'bob' } });
    const again = (await call('GET', '/api/account/invitations', { token: bob.token })).json;
    await call('POST', '/api/account/invitations/accept', { token: bob.token, body: { id: again[0].id } });
    await call('POST', '/api/tests', { token: alice.token, body: scenario() });
    await call('POST', '/api/runs', { token: alice.token, body: { name: 'login-flow' } });
    const [note] = (await call('GET', '/api/notifications', { token: bob.token })).json;
    assert.equal((await call('DELETE', `/api/notifications/${note.id}`, { token: bob.token })).status, 403);
    assert.equal((await call('POST', '/api/backend/openapi', { token: bob.token, body: { url: 'http://127.0.0.1:1/openapi.json' } })).status, 403);
    assert.equal((await call('DELETE', `/api/notifications/${note.id}`, { token: alice.token })).status, 200);
  });

  it('reserves the platform display name and limits guesses per account across clients', async () => {
    for (const displayName of ['AdminGateway', 'Admin  Gateway', 'ADMIN GATEWAY', 'Admın_Gateway']) {
      const reserved = await call('POST', '/api/auth/register', { body: { username: 'mallory', password: 'correct-horse', displayName } });
      assert.deepEqual([reserved.status, reserved.json.code], [409, 'DISPLAY_NAME_RESERVED'], displayName);
    }

    const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'gts-throttle-'));
    const accounts = createAccountService({ collections: createCollections({ engine: 'file', dataDir }) });
    await accounts.register({ username: 'victim', password: 'correct-horse' });
    // Every attempt claims a new client address (as a spoofed X-Forwarded-For would).
    for (let attempt = 0; attempt < 30; attempt += 1) {
      await assert.rejects(accounts.login({ username: 'victim', password: 'wrong-guess' }, { clientKey: `10.0.0.${attempt}` }), { code: 'INVALID_CREDENTIALS' });
    }
    await assert.rejects(accounts.login({ username: 'victim', password: 'correct-horse' }, { clientKey: '10.9.9.9' }), { code: 'LOGIN_THROTTLED' });
    await fs.rm(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  });

  it('connects Slack per user without exposing the token and shares a run', async () => {
    const alice = await register('alice');
    await call('POST', '/api/tests', { token: alice.token, body: scenario() });
    const run = (await call('POST', '/api/runs', { token: alice.token, body: { name: 'login-flow' } })).json;

    assert.equal((await call('POST', `/api/runs/${run.runId}/share/slack`, { token: alice.token, body: {} })).status, 409);
    assert.equal((await call('PUT', '/api/account/connections/slack', {
      token: alice.token,
      body: { botToken: 'xoxb-wrong', channelId: 'C0000001' },
    })).status, 502);

    const connected = await call('PUT', '/api/account/connections/slack', {
      token: alice.token,
      body: { botToken: 'xoxb-valid', channelId: 'C0000001', autoNotify: 'failed' },
    });
    assert.equal(connected.status, 200);
    assert.deepEqual(
      [connected.json.slack.connected, connected.json.slack.channelName, connected.json.slack.autoNotify],
      [true, 'qa-results', 'failed'],
    );
    assert.doesNotMatch(connected.text, /xoxb-valid/u);

    const shared = await call('POST', `/api/runs/${run.runId}/share/slack`, {
      token: alice.token,
      body: { include: { summary: true, logs: true, screenshots: true }, note: 'bakar mısınız' },
    });
    assert.equal(shared.status, 200);
    assert.equal(shared.json.files, 3);
    const payload = slack.shared.at(-1);
    assert.deepEqual([payload.token, payload.channelId, payload.note], ['xoxb-valid', 'C0000001', 'bakar mısınız']);
    assert.deepEqual(payload.files.map((file) => file.title), ['Test logları', 'Adım 01 · Goto URL', 'Adım 02 · Click Button']);
    assert.deepEqual(payload.files[1].data, PNG);

    assert.equal((await call('POST', `/api/runs/${run.runId}/share/slack`, {
      token: alice.token,
      body: { include: { summary: false } },
    })).status, 400);
    assert.equal((await call('DELETE', '/api/account/connections/slack', { token: alice.token })).json.slack.connected, false);
  });

  it('deletes an account: data is erased, or handed to an admin, and visitors keep their accounts', async () => {
    const alice = await register('alice');
    const bob = await register('bob');
    const carol = await register('carol');
    await call('POST', '/api/tests', { token: alice.token, body: scenario() });
    const run = (await call('POST', '/api/runs', { token: alice.token, body: { name: 'login-flow' } })).json;

    // One account can be a member of several other workspaces at once.
    for (const owner of [alice, carol]) {
      await call('POST', '/api/account/invites', { token: owner.token, body: { role: 'visitor', username: 'bob' } });
    }
    for (const invitation of (await call('GET', '/api/account/invitations', { token: bob.token })).json) {
      await call('POST', '/api/account/invitations/accept', { token: bob.token, body: { id: invitation.id } });
    }
    assert.equal((await call('GET', '/api/auth/me', { token: bob.token })).json.workspaces.length, 3);

    assert.equal((await call('DELETE', '/api/account', { token: alice.token, body: { password: 'wrong' } })).status, 400);
    const erased = await call('DELETE', '/api/account', { token: alice.token, body: { password: 'correct-horse' } });
    assert.deepEqual([erased.status, erased.json.transferredTo], [200, null]);
    assert.equal((await call('GET', '/api/auth/me', { token: alice.token })).status, 401);
    assert.equal((await call('POST', '/api/auth/login', { body: { username: 'alice', password: 'correct-horse' } })).status, 401);
    // The visitor still has an account but no longer sees the erased workspace or its media.
    const bobAfter = (await call('GET', '/api/auth/me', { token: bob.token })).json;
    assert.deepEqual(bobAfter.workspaces.map((workspace) => workspace.ownerUsername).sort(), ['bob', 'carol']);
    assert.equal((await call('GET', run.artifacts.screenshots[0], { token: bob.token })).status, 404);
    assert.equal((await register('alice')).workspace.role, 'owner');
    assert.deepEqual((await call('GET', '/api/tests', { token: (await call('POST', '/api/auth/login', { body: { username: 'alice', password: 'correct-horse' } })).json.token })).json, []);

    // With an admin present the workspace and its data survive under the admin.
    await call('POST', '/api/tests', { token: carol.token, body: scenario('kept') });
    await call('PATCH', `/api/account/members/${bob.user.id}`, { token: carol.token, body: { role: 'admin' } });
    const handed = (await call('DELETE', '/api/account', { token: carol.token, body: { password: 'correct-horse' } })).json;
    assert.equal(handed.transferredTo, 'bob');
    const inherited = (await call('POST', '/api/auth/workspace', { token: bob.token, body: { workspaceId: carol.user.id } })).json;
    assert.equal(inherited.workspace.role, 'owner');
    assert.equal(inherited.workspace.ownerUsername, 'bob');
    assert.deepEqual((await call('GET', '/api/tests', { token: bob.token })).json.map((test) => test.name), ['kept']);
  });

  it('validates scenarios and reports unknown routes as JSON', async () => {
    const alice = await register('alice');
    assert.equal((await call('POST', '/api/tests', { token: alice.token, body: { name: '../x', type: 'e2e', steps: [] } })).status, 400);
    assert.equal((await call('POST', '/api/runs', { token: alice.token, body: { name: 'missing' } })).status, 404);
    assert.equal((await call('POST', '/api/runs', { token: alice.token, body: { name: 'bad name' } })).status, 400);
    const unknown = await call('GET', '/api/nope', { token: alice.token });
    assert.deepEqual([unknown.status, unknown.json.error], [404, 'Not found']);
  });
});

describe('statusesFromLifecycleLogs', () => {
  it('maps lifecycle log lines to per-step states', () => {
    const logs = [
      { message: '🚀 Test başladı: x' },
      { message: '▶️ Adım 01 başladı: Goto' },
      { message: '✅ Adım 01 tamamlandı: Goto' },
      { message: '▶️ Adım 02 başladı: Click' },
      { message: '❌ Adım 02 başarısız: Click' },
      { message: '▶️ Adım 09 başladı: out of range' },
    ];
    assert.deepEqual(statusesFromLifecycleLogs(3, logs), ['passed', 'failed', 'pending']);
    assert.deepEqual(statusesFromLifecycleLogs(2, []), ['pending', 'pending']);
  });
});
