import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

import { createApp } from '../server/server.js';
import { panelPath } from '../shared/panel-url.js';

process.env.MONGODB_DISABLED = 'true';

describe('PANEL_URL', () => {
  it('keeps only the path, without a trailing slash', () => {
    assert.equal(panelPath(undefined), '');
    assert.equal(panelPath(' '), '');
    assert.equal(panelPath('https://test.sirket.com'), '');
    assert.equal(panelPath('https://test.sirket.com/'), '');
    assert.equal(panelPath('https://sirket.com/test-suite'), '/test-suite');
    assert.equal(panelPath('http://127.0.0.1:5003/araclar/test-suite/'), '/araclar/test-suite');
  });

  it('refuses anything that is not a full web address', () => {
    for (const value of ['/test-suite', 'sirket.com/test-suite', 'sirket.com:443/test-suite', 'ftp://sirket.com', 'https://sirket.com/a b', 'https://sirket.com/(x)']) {
      assert.throws(() => panelPath(value), /PANEL_URL geçersiz/u, value);
    }
  });
});

describe('panel below another site', () => {
  let rootDir;
  let server;
  let base;

  before(async () => {
    rootDir = await fs.mkdtemp(path.join(os.tmpdir(), 'gts-panel-url-'));
    const clientDir = path.join(rootDir, 'dist');
    await fs.mkdir(path.join(clientDir, 'assets'), { recursive: true });
    await fs.writeFile(path.join(clientDir, 'index.html'), '<title>panel</title>');
    await fs.writeFile(path.join(clientDir, 'assets', 'app.js'), 'export default 1;');
    const app = createApp({
      rootDir, clientDir, appSecret: 'test-secret', runnerMode: 'local', jenkinsService: { configured: false },
      panelUrl: 'https://sirket.com/test-suite',
    });
    server = await new Promise((resolve) => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)); });
    base = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => { server.close(resolve); });
    await fs.rm(rootDir, { recursive: true, force: true });
  });

  // A proxy may pass the path on or remove it; both have to work.
  for (const prefix of ['/test-suite', '']) {
    it(`answers the API, files and pages at ${prefix || '/'}`, async () => {
      const config = await fetch(`${base}${prefix}/api/config`);
      assert.equal((await config.json()).name, 'Gateway-TestSuite');
      const script = await fetch(`${base}${prefix}/assets/app.js`);
      assert.equal(await script.text(), 'export default 1;');
      for (const page of ['', '/', '/?invite=kod', '/backend/edit?name=a']) {
        const response = await fetch(`${base}${prefix}${page}`);
        assert.equal(await response.text(), '<title>panel</title>', page);
      }
      assert.equal((await fetch(`${base}${prefix}/api/yok`, { headers: { authorization: 'Bearer x' } })).status, 401);
    });
  }

  it('leaves a path that only starts with the same letters alone', async () => {
    const response = await fetch(`${base}/test-suites/api/config`);
    assert.equal(await response.text(), '<title>panel</title>');
  });
});
