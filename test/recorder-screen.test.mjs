import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

import { createApp } from '../server/server.js';
import { isRemoteRequest, machineHasScreen } from '../server/http.js';
import { frameGap } from '../server/browser/recorder-screen.js';
import { createRecorder } from '../server/services/recorder.js';
import { readRecorderInput } from '../server/services/recorder-stream.js';
import { hashPassword } from '../server/services/security.js';
import { createInputSender, createMessageReader, recorderKey } from '../src/lib/recorder-screen.js';

const NGROK = { 'x-forwarded-for': '203.0.113.7, 127.0.0.1', 'x-forwarded-host': 'panel.ngrok-free.dev' };

async function until(check, what, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > deadline) assert.fail(`Beklenen olmadı: ${what}`);
    await new Promise((resolve) => { setTimeout(resolve, 40); });
  }
}

describe('who counts as a remote caller', () => {
  const request = (headers, remoteAddress = '127.0.0.1') => ({
    headers, socket: { remoteAddress }, get: (name) => headers[name.toLowerCase()],
  });
  it('trusts only a request whose every hop is this machine', () => {
    assert.equal(isRemoteRequest(request({ host: 'localhost:5173', 'x-forwarded-for': '127.0.0.1' })), false);
    assert.equal(isRemoteRequest(request({ host: '[::1]:5003' }, '::1')), false);
    assert.equal(isRemoteRequest(request({ host: '127.0.0.1:5003' }, '::ffff:127.0.0.1')), false);
    assert.equal(isRemoteRequest(request({ host: 'panel.ngrok-free.dev' })), true);
    assert.equal(isRemoteRequest(request({ host: 'localhost:5173', ...NGROK })), true);
    assert.equal(isRemoteRequest(request({ host: 'localhost:5173' }, '192.168.1.20')), true);
    assert.equal(isRemoteRequest(request({ host: 'localhost.example.com' })), true);
    assert.equal(isRemoteRequest(request({})), true);
  });
});

describe('recorder input', () => {
  it('keeps known actions and drops everything else in them', () => {
    assert.deepEqual(readRecorderInput({ events: [
      { type: 'down', x: 2, y: -1, button: 'left', clicks: 9, extra: 'x' },
      { type: 'key', key: 'Shift+Tab' },
      { type: 'choose', id: 1, index: null },
    ] }), [
      { type: 'down', x: 1, y: 0, button: 'left', clicks: 3 },
      { type: 'key', key: 'Shift+Tab' },
      { type: 'choose', id: 1, index: null },
    ]);
  });
  it('rejects unknown actions, keys and addresses', () => {
    for (const event of [
      { type: 'constructor' }, { type: 'evaluate', text: '1' }, { type: 'key', key: 'ControlOrMeta+v' },
      { type: 'move', x: 'a', y: 0 }, { type: 'goto', url: 'file:///etc/passwd' }, { type: 'text', text: 'a'.repeat(201) },
    ]) assert.throws(() => readRecorderInput({ events: [event] }), undefined, JSON.stringify(event));
    assert.throws(() => readRecorderInput({}));
  });
  it('slows the picture down when nobody is using the page', () => {
    assert.ok(frameGap(0) < frameGap(10_000) && frameGap(10_000) < frameGap(120_000));
  });
});

describe('panel side of the recorder screen', () => {
  it('reassembles messages that arrive in pieces', () => {
    const seen = [];
    const read = createMessageReader((type, payload) => seen.push([type, Buffer.from(payload).toString()]));
    const bytes = Buffer.concat([Buffer.from([1, 0, 0, 0, 3]), Buffer.from('abc'), Buffer.from([0, 0, 0, 0, 0]), Buffer.from([2, 0, 0, 0, 2]), Buffer.from('{}')]);
    for (const byte of bytes) read(Uint8Array.of(byte));
    read(new Uint8Array(bytes));
    assert.deepEqual(seen, [[1, 'abc'], [0, ''], [2, '{}'], [1, 'abc'], [0, ''], [2, '{}']]);
  });
  it('sends one request at a time, keeps the order and merges movement', async () => {
    const sent = [];
    let release;
    const push = createInputSender({ moveGapMs: 5, send: (events) => { sent.push(events); return new Promise((resolve) => { release = resolve; }); } });
    push({ type: 'down', x: 0 });
    push({ type: 'move', x: 0.1 });
    push({ type: 'move', x: 0.2 });
    push({ type: 'up', x: 0.2 });
    push({ type: 'text', text: 'a' });
    push({ type: 'text', text: 'ş' });
    assert.equal(sent.length, 1);
    release();
    await until(() => sent.length === 2, 'ikinci istek');
    assert.deepEqual(sent, [[{ type: 'down', x: 0 }], [{ type: 'move', x: 0.2 }, { type: 'up', x: 0.2 }, { type: 'text', text: 'aş' }]]);
  });
  it('sends named keys as keys and leaves letters and paste to the field', () => {
    assert.equal(recorderKey({ key: 'Enter' }), 'Enter');
    assert.equal(recorderKey({ key: 'Tab', shiftKey: true }), 'Shift+Tab');
    assert.equal(recorderKey({ key: 'A', metaKey: true }), 'ControlOrMeta+a');
    assert.equal(recorderKey({ key: 'v', ctrlKey: true }), null);
    assert.equal(recorderKey({ key: 'ş' }), null);
  });
});

describe('recording in the panel with a real browser', () => {
  let site;
  let address;
  before(async () => {
    const box = 'position:absolute;left:0;width:400px;height:60px;';
    site = http.createServer((request, response) => {
      response.setHeader('content-type', 'text/html; charset=utf-8');
      if (request.url !== '/') return response.end(`<title>Sayfa ${request.url}</title><h1>${request.url}</h1>`);
      return response.end(`<title>Form</title><style>body{margin:0}</style>
        <input id="ad" style="${box}top:0">
        <select id="sehir" style="${box}top:100px"><option value="06">Ankara</option><option value="34">İstanbul</option></select>
        <button id="kaydet" style="${box}top:200px">Kaydet</button>
        <a id="yeni" target="_blank" href="/yeni" style="${box}top:300px;display:block">Yeni sekme</a>`);
    });
    await new Promise((resolve) => { site.listen(0, '127.0.0.1', resolve); });
    address = `http://127.0.0.1:${site.address().port}/`;
  });
  after(() => { site.closeAllConnections(); site.close(); });

  it('shows the page, records what the viewer does and follows new tabs', async () => {
    let steps = [];
    const recorder = createRecorder({ liveStore: { writeLive: async (next) => { steps = next; }, readLive: async () => steps } });
    const started = await recorder.start({ url: address, view: 'panel' });
    try {
      assert.equal(started.view, 'panel');
      let screen;
      let frames = 0;
      let frame;
      recorder.watch((event) => {
        if (event.type === 'screen') screen = event.screen;
        if (event.type === 'frame') { frames += 1; frame = event.frame; }
      });
      await until(() => frames && steps.length === 1 && screen?.tabs[0]?.title === 'Form', 'ilk görüntü');
      assert.deepEqual([...frame.subarray(0, 2)], [0xff, 0xd8]);

      const click = (top) => {
        const point = { x: 100 / 1280, y: (top + 30) / 800, button: 'left', clicks: 1 };
        recorder.input(readRecorderInput({ events: [{ type: 'down', ...point }, { type: 'up', ...point }] }));
      };
      const before = frames;
      click(0);
      recorder.input([{ type: 'text', text: 'Şule Ağır' }, { type: 'key', key: 'Enter' }]);
      await until(() => steps.at(-1)?.type === 'press', 'Enter adımı');
      assert.equal(steps.find((step) => step.type === 'fill').value, 'Şule Ağır');
      await until(() => frames > before, 'yeni görüntü');

      click(100);
      const picker = await until(() => screen.picker, 'seçenek listesi');
      assert.deepEqual(picker.options.map((option) => [option.label, option.selected]), [['Ankara', true], ['İstanbul', false]]);
      recorder.input([{ type: 'choose', id: picker.id, index: 1 }]);
      await until(() => steps.at(-1)?.type === 'selectOption', 'seçim adımı');
      assert.deepEqual(steps.at(-1).optionValues, ['34']);
      assert.equal(screen.picker, null);

      click(200);
      await until(() => steps.at(-1)?.type === 'click', 'tıklama adımı');

      click(300);
      await until(() => screen.tabs.length === 2 && screen.url.endsWith('/yeni'), 'yeni sekme');
      await until(() => screen.tabs[1].title === 'Sayfa /yeni', 'yeni sekmenin başlığı');
      recorder.input([{ type: 'tab', id: screen.tabs[0].id }]);
      await until(() => screen.url === address, 'ilk sekmeye dönüş');

      recorder.input([{ type: 'goto', url: `${address}ikinci` }]);
      await until(() => steps.at(-1)?.url?.endsWith('/ikinci'), 'adres çubuğu adımı');
      recorder.input([{ type: 'back' }]);
      await until(() => steps.at(-1)?.type === 'goto' && steps.at(-1).url === address, 'geri adımı');
    } finally { await recorder.stop(); }
    assert.equal(recorder.status().running, false);
    assert.throws(() => recorder.watch(() => {}), { statusCode: 409 });
  });

  it('closes the hidden browser when nobody has been watching', async () => {
    const recorder = createRecorder({ unwatchedTimeoutMs: 300, liveStore: { writeLive: async () => {}, readLive: async () => [] } });
    await recorder.start({ url: address, view: 'panel' });
    const stopWatching = recorder.watch(() => {});
    await new Promise((resolve) => { setTimeout(resolve, 900); });
    assert.equal(recorder.status().running, true);
    stopWatching();
    await until(() => !recorder.status().running, 'tarayıcının kapanması');
  });
});

describe('recorder permission over HTTP', () => {
  let server;
  let rootDir;
  let call;
  let base;
  const starts = [];
  const inputs = [];
  let view = null;
  let remoteUse = false;
  let stopped = 0;
  let listener;
  let unwatched = 0;
  before(async () => {
    rootDir = await fs.mkdtemp(path.join(os.tmpdir(), 'gts-recorder-'));
    const session = {
      status: () => ({ running: Boolean(view), view, remote: remoteUse }),
      start: async (options) => { starts.push(options); ({ view, remote: remoteUse } = options); return { started: true, view }; },
      stop: async () => { stopped += 1; view = null; },
      input: (events) => inputs.push(...events),
      watch: (next) => { listener = next; next({ type: 'frame', frame: Buffer.from('jpeg') }); return () => { unwatched += 1; }; },
    };
    const app = createApp({
      rootDir, jenkinsService: { configured: false }, runnerMode: 'local', clientDir: null, appSecret: 'test-secret',
      systemAdminPasswordHash: await hashPassword('system-only-fixture'),
      recorders: { forUser: () => session, stopAll: async () => {} }, hasScreen: true,
    });
    server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => { server.once('listening', resolve); });
    base = `http://127.0.0.1:${server.address().port}`;
    call = async (method, url, { body, token, remote } = {}) => {
      const response = await fetch(base + url, {
        method,
        headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(remote ? NGROK : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return { status: response.status, json: await response.json().catch(() => null) };
    };
  });
  after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => { server.close(resolve); });
    await fs.rm(rootDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  });

  it('needs the system admin permission from another computer and shows it in the panel', async () => {
    const user = (await call('POST', '/api/auth/register', { body: { username: 'uzak', password: 'uzak-fixture-1' } })).json;
    const { token } = user;
    const admin = (await call('POST', '/api/auth/login', { body: { username: 'AdminGateway', password: 'system-only-fixture' } })).json.token;

    // At this machine it opens in the panel as well, without that permission and whatever the caller asks for.
    assert.equal((await call('GET', '/api/recorder', { token })).json.allowed, true);
    assert.equal((await call('POST', '/api/recorder/start', { token, body: { url: 'https://example.com', view: 'window', remote: true } })).status, 202);
    assert.deepEqual([starts.at(-1).view, starts.at(-1).remote], ['panel', false]);
    view = null;

    // From elsewhere it is refused until the admin allows it.
    assert.equal((await call('GET', '/api/recorder', { token, remote: true })).json.allowed, false);
    for (const [method, url] of [['POST', '/api/recorder/start'], ['GET', '/api/recorder/screen'], ['POST', '/api/recorder/input']]) {
      const denied = await call(method, url, { token, remote: true, body: method === 'POST' ? { view: 'window', events: [] } : undefined });
      assert.equal(denied.status, 403, url);
    }
    assert.equal(starts.length, 1);

    const { users } = (await call('GET', '/api/admin/directory', { token: admin })).json;
    assert.deepEqual(users.map((item) => [item.username, item.remoteRecorder]), [['uzak', false]]);
    const permission = `/api/admin/users/${users[0].id}/remote-recorder`;
    assert.equal((await call('PUT', permission, { token, body: { allowed: true } })).status, 403);
    assert.equal((await call('PUT', permission, { token: admin, body: { allowed: 'evet' } })).status, 400);
    assert.equal((await call('PUT', '/api/admin/users/yok/remote-recorder', { token: admin, body: { allowed: true } })).status, 404);
    assert.equal((await call('PUT', permission, { token: admin, body: { allowed: true } })).status, 200);

    assert.equal((await call('GET', '/api/recorder', { token, remote: true })).json.allowed, true);
    const started = await call('POST', '/api/recorder/start', { token, remote: true, body: { url: 'https://example.com', view: 'window', remote: false } });
    assert.equal(started.json.view, 'panel');
    assert.equal(starts.at(-1).remote, true);
    assert.equal((await call('POST', '/api/recorder/input', { token, remote: true, body: { events: [{ type: 'back' }] } })).status, 204);
    assert.deepEqual(inputs, [{ type: 'back' }]);

    const response = await fetch(`${base}/api/recorder/screen`, { headers: { authorization: `Bearer ${token}`, ...NGROK } });
    const seen = [];
    const read = createMessageReader((type, payload) => seen.push([type, Buffer.from(payload).toString()]));
    const reader = response.body.getReader();
    while (!seen.length) read((await reader.read()).value);
    listener({ type: 'changed' });
    while (seen.length < 2) read((await reader.read()).value);
    assert.deepEqual(seen, [[1, 'jpeg'], [2, '{"type":"changed"}']]);
    await reader.cancel();
    await until(() => unwatched === 1, 'izlemenin bırakılması');

    // Taking the permission back ends the open browser as well.
    assert.equal((await call('PUT', permission, { token: admin, body: { allowed: false } })).status, 200);
    assert.equal(stopped, 1);
    assert.equal((await call('POST', '/api/recorder/start', { token, remote: true, body: {} })).status, 403);

    // A recording at this machine never needed it, so that one goes on.
    assert.equal((await call('POST', '/api/recorder/start', { token, body: {} })).status, 202);
    assert.equal((await call('PUT', permission, { token: admin, body: { allowed: false } })).status, 200);
    assert.equal(stopped, 1);
  });
});

it('always uses the panel on a server without a screen, and still asks for the permission', async (t) => {
  assert.deepEqual([
    machineHasScreen({}, 'linux'), machineHasScreen({ DISPLAY: ':0' }, 'linux'),
    machineHasScreen({ WAYLAND_DISPLAY: 'wayland-0' }, 'linux'), machineHasScreen({}, 'darwin'),
  ], [false, true, true, true]);

  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), 'gts-server-'));
  const views = [];
  const session = {
    status: () => ({ running: false, view: null }), stop: async () => {},
    start: async ({ view }) => { views.push(view); return { started: true, view }; },
  };
  const app = createApp({
    rootDir, jenkinsService: { configured: false }, runnerMode: 'local', clientDir: null, appSecret: 'test-secret',
    recorders: { forUser: () => session, stopAll: async () => {} }, hasScreen: false,
  });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => { server.once('listening', resolve); });
  t.after(async () => {
    await new Promise((resolve) => { server.close(resolve); });
    await fs.rm(rootDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  });
  let token;
  // A proxy that forwards nothing about the caller makes every request look local.
  const call = async (method, url, body) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}${url}`, {
      method, headers: { 'content-type': 'application/json', connection: 'close', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, json: await response.json().catch(() => null) };
  };
  const registered = (await call('POST', '/api/auth/register', { username: 'sunucu', password: 'sunucu-fixture-1' })).json;
  token = registered.token;
  assert.equal((await call('GET', '/api/recorder')).json.allowed, false);
  assert.equal((await call('POST', '/api/recorder/start', {})).status, 403);

  await app.locals.services.accounts.setRemoteRecorder(registered.user.id, true);
  assert.equal((await call('GET', '/api/recorder')).json.allowed, true);
  assert.equal((await call('POST', '/api/recorder/start', { view: 'window' })).status, 202);
  assert.deepEqual(views, ['panel']);
});
