import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';

export const VIDEO_SIZE = Object.freeze({ width: 1_920, height: 1_080 });
const FPS = 25;
const STOP_TIMEOUT_MS = 20_000;

/** Playwright downloads a minimal ffmpeg (VP8 only) next to its browsers. */
function bundledFfmpeg() {
  const roots = [
    process.env.PLAYWRIGHT_BROWSERS_PATH,
    path.join(os.homedir(), 'Library', 'Caches', 'ms-playwright'),
    path.join(os.homedir(), '.cache', 'ms-playwright'),
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'ms-playwright') : null,
  ].filter(Boolean);
  for (const root of roots) {
    let entries = [];
    try { entries = fs.readdirSync(root); } catch { continue; }
    for (const entry of entries.filter((name) => name.startsWith('ffmpeg')).sort().reverse()) {
      const directory = path.join(root, entry);
      const binary = fs.readdirSync(directory).find((name) => /^ffmpeg/u.test(name));
      if (binary) return path.join(directory, binary);
    }
  }
  return null;
}

function probe(command) {
  const result = spawnSync(command, ['-hide_banner', '-encoders'], { encoding: 'utf8', timeout: 5_000 });
  if (result.error || result.status !== 0) return null;
  return { command, h264: /\blibx264\b/u.test(result.stdout) };
}

let cachedEncoder;

/**
 * Pick the best available encoder once per process: a full ffmpeg build gives
 * H.264/MP4 (plays everywhere, including Slack), otherwise Playwright's bundled
 * ffmpeg encodes VP8/WebM at a far higher bitrate than Playwright's own 1 Mbit.
 */
export function resolveVideoEncoder() {
  if (cachedEncoder !== undefined) return cachedEncoder;
  const candidates = [process.env.FFMPEG_PATH, 'ffmpeg', bundledFfmpeg()].filter(Boolean);
  cachedEncoder = null;
  for (const candidate of candidates) {
    const encoder = probe(candidate);
    if (encoder) {
      cachedEncoder = { ...encoder, extension: encoder.h264 ? '.mp4' : '.webm' };
      break;
    }
  }
  return cachedEncoder;
}

function encoderArguments(encoder, { width, height }, outputFile) {
  const input = ['-loglevel', 'error', '-f', 'image2pipe', '-avioflags', 'direct', '-fpsprobesize', '0',
    '-probesize', '32', '-analyzeduration', '0', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', 'pipe:0', '-y', '-an', '-r', String(FPS)];
  const frame = ['-vf', `pad=${width}:${height}:0:0:gray,crop=${width}:${height}:0:0`];
  const codec = encoder.h264
    ? ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-movflags', '+faststart']
    : ['-c:v', 'vp8', '-qmin', '0', '-qmax', '34', '-crf', '6', '-deadline', 'realtime', '-speed', '6', '-b:v', '8M', '-threads', '4'];
  return [...input, ...codec, ...frame, outputFile];
}

/**
 * Record a page at full resolution. Chromium only emits a screencast frame
 * when pixels change, so the previous frame is repeated to keep real time.
 * Returns null when high-quality recording is unavailable; callers then fall
 * back to Playwright's built-in recorder.
 */
export async function startVideoRecording(page, { directory, baseName = 'session', size = VIDEO_SIZE } = {}) {
  const encoder = resolveVideoEncoder();
  if (!encoder || typeof page?.screencast?.start !== 'function') return null;

  fs.mkdirSync(directory, { recursive: true });
  const outputFile = path.join(directory, `${baseName}${encoder.extension}`);
  const ffmpeg = spawn(encoder.command, encoderArguments(encoder, size, outputFile), {
    stdio: ['pipe', 'ignore', 'pipe'],
  });
  const exited = new Promise((resolve) => {
    ffmpeg.once('exit', (code) => resolve(code));
    ffmpeg.once('error', () => resolve(-1));
  });
  ffmpeg.stdin.on('error', () => {});

  let lastFrame = null;
  let startedAt = 0;
  let frames = 0;
  const write = (buffer, count) => {
    if (!ffmpeg.stdin.writable) return;
    for (let index = 0; index < count; index += 1) ffmpeg.stdin.write(buffer);
    frames += count;
  };
  // Use one cumulative clock. Rounding every callback up to a frame stretches
  // a 25 fps recording when Chromium emits frames more frequently than 25 Hz.
  const flushUntil = (now, final = false) => {
    const elapsedFrames = ((now - startedAt) / 1_000) * FPS;
    const target = final ? Math.max(1, Math.ceil(elapsedFrames)) : Math.floor(elapsedFrames);
    if (lastFrame && target > frames) write(lastFrame, target - frames);
  };

  try {
    // Capture the initial viewport before allowing the first test action.
    // start() alone does not guarantee delivery of the first screencast frame.
    lastFrame = await page.screenshot({ type: 'jpeg', quality: 92 });
    startedAt = performance.now();
    await page.screencast.start({
      size,
      quality: 92,
      onFrame: ({ data }) => {
        const now = performance.now();
        flushUntil(now);
        lastFrame = data;
      },
    });
  } catch {
    ffmpeg.kill('SIGKILL');
    return null;
  }

  let stopped = null;
  async function stop() {
    stopped ||= (async () => {
      await page.screencast.stop().catch(() => {});
      // Hold the final frame for the time since it was captured so the video
      // ends where the test actually ended.
      flushUntil(performance.now(), true);
      ffmpeg.stdin.end();
      const timer = setTimeout(() => ffmpeg.kill('SIGKILL'), STOP_TIMEOUT_MS);
      const code = await exited;
      clearTimeout(timer);
      if (code !== 0 || !frames || !fs.existsSync(outputFile)) {
        fs.rmSync(outputFile, { force: true });
        return null;
      }
      return outputFile;
    })();
    return stopped;
  }

  return { outputFile, stop };
}
