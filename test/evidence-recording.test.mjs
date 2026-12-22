import assert from 'node:assert/strict';
import { it } from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { chromium } from 'playwright';
import { startVideoRecording, resolveVideoEncoder } from '../server/services/video-recorder.js';
import { createMediaStore } from '../server/services/media.js';
import { jenkinsRunResult } from '../server/services/jenkins-result.js';

it('orders archived screenshots numerically even when their database order is arbitrary', async () => {
  const store = createMediaStore({ engine: 'filesystem', dataDir: '/unused', index: {
    ensureIndex() {},
    async find() { return [10, 2, 12, 1, 11].map((n) => ({ id: String(n), runId: 'run', kind: 'image', fileName: `step-${n}-passed.png` })); },
  } });
  const [run] = await store.listRuns('workspace');
  assert.deepEqual(run.artifacts.screenshots.map((s) => s.id), ['1', '2', '10', '11', '12']);
});

it('uses manifest step order instead of the Jenkins artifact listing order', () => {
  const steps = [1, 2, 10, 11, 12].map((n) => ({ stepId: `s${n}`, testButton: 'Click Button', screenshot: `step-${n}.png`, status: 'passed' }));
  const screenshots = [1, 10, 11, 12, 2].map((n) => `local-${n}.png`);
  const result = jenkinsRunResult({ name: 'ordered', type: 'e2e', steps: [] }, { status: 'passed' }, {
    manifest: { steps }, screenshots,
    sourceToLocal: new Map([1, 2, 10, 11, 12].map((n) => [`step-${n}.png`, `local-${n}.png`])),
  });
  assert.deepEqual(result.artifacts.screenshots, [1, 2, 10, 11, 12].map((n) => `local-${n}.png`));
});

it('records the initial viewport and keeps video duration aligned with wall time', async (t) => {
  if (!resolveVideoEncoder() || spawnSync('ffprobe', ['-version']).status !== 0) return t.skip('ffmpeg/ffprobe unavailable');
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'video-clock-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 320, height: 180 } });
  await page.setContent('<body style="margin:0;background:rgb(255,0,0)"></body>');
  const recording = await startVideoRecording(page, { directory, size: { width: 320, height: 180 } });
  assert.ok(recording);
  const started = performance.now();
  await page.waitForTimeout(100);
  await page.evaluate(() => new Promise((resolve) => {
    let frame = 0;
    function tick() {
      document.body.style.background = frame % 2 ? 'blue' : 'lime';
      if (++frame < 30) requestAnimationFrame(tick); else resolve();
    }
    requestAnimationFrame(tick);
  }));
  const elapsed = (performance.now() - started) / 1000;
  const file = await recording.stop();
  assert.ok(file);
  const probe = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'json', file], { encoding: 'utf8' });
  const duration = Number(JSON.parse(probe.stdout).format.duration);
  assert.ok(Math.abs(duration - elapsed) < 0.3, `video=${duration}s, elapsed=${elapsed}s`);
  const firstPixel = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-frames:v', '1', '-vf', 'crop=2:2:0:0', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1']);
  assert.equal(firstPixel.status, 0);
  assert.ok(firstPixel.stdout[0] > 200 && firstPixel.stdout[1] < 40 && firstPixel.stdout[2] < 40, 'first frame should contain the original red viewport');
});
