import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { runNativeScript } from './native-script-runner.js';

const CHILD = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'runner', 'script-child.mjs');
const MAX_OUTPUT_BYTES = 24 * 1024 * 1024;

let cachedFlags;
/**
 * Node flags that lock the script process down: no file system beyond the
 * runner itself, no child processes or workers. Flag names differ between
 * Node releases, so the first set this runtime accepts is used.
 */
export function isolationFlags() {
  if (cachedFlags !== undefined) return cachedFlags;
  const candidates = [
    ['--permission', `--allow-fs-read=${CHILD}`, '--allow-net'],
    ['--permission', `--allow-fs-read=${CHILD}`],
    ['--experimental-permission', `--allow-fs-read=${CHILD}`],
  ];
  cachedFlags = null;
  for (const flags of candidates) {
    const probe = spawnSync(process.execPath, [...flags, '-e', 'fetch("http://127.0.0.1:9").catch((e) => process.exit(e?.cause?.code === "ERR_ACCESS_DENIED" ? 3 : 0))'], { env: {}, timeout: 10_000 });
    if (probe.status === 0) { cachedFlags = flags; break; }
  }
  return cachedFlags;
}

/**
 * Run a script and collect what it reported. The child gets an empty
 * environment: server secrets never reach user code, and the variables it may
 * use arrive only through the job.
 */
export function runScript({ language = 'javascript', code, env = {}, timeoutMs = 120_000, requestTimeoutMs = 30_000, onEvent, allowNative = false, requireIsolation = false } = {}) {
  if (language === 'python' || language === 'go') {
    if (allowNative) return runNativeScript({ language, code, env, timeoutMs, onEvent });
    return Promise.resolve({ tests: [], setup: null, fatal: 'Python ve Go testleri Jenkins agent üzerinde çalışır.', secrets: [], isolated: true });
  }
  return new Promise((resolve) => {
    const flags = isolationFlags();
    if (requireIsolation && !flags) {
      resolve({ tests: [], setup: null, fatal: 'Jenkins agent üzerinde Node izin modeli etkinleştirilemedi.', secrets: [], isolated: false });
      return;
    }
    const child = spawn(process.execPath, ['--max-old-space-size=256', '--no-warnings', ...(flags || []), CHILD], { env: {}, stdio: ['pipe', 'pipe', 'pipe'] });
    const outcome = { tests: [], setup: null, fatal: null, secrets: [], isolated: Boolean(flags) };
    let buffer = '';
    let stderr = '';
    let received = 0;
    let settled = false;
    let finished = false;

    const finish = (fatal) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (fatal && !outcome.fatal) outcome.fatal = fatal;
      child.kill('SIGKILL');
      resolve(outcome);
    };
    const timer = setTimeout(() => finish(`Script ${Math.round(timeoutMs / 1_000)} saniyede bitmedi ve durduruldu. Sonsuz döngü ya da yanıt vermeyen bir istek olabilir.`), timeoutMs);

    const handle = (event) => {
      if (event.type === 'secret') outcome.secrets.push(String(event.value));
      else if (event.type === 'setup') outcome.setup = event;
      else if (event.type === 'test') outcome.tests.push(event);
      else if (event.type === 'fatal') outcome.fatal = event.error;
      else if (event.type === 'done') finished = true;
      onEvent?.(event);
    };

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      received += chunk.length;
      if (received > MAX_OUTPUT_BYTES) return finish('Script çok fazla çıktı üretti ve durduruldu.');
      buffer += chunk;
      let newline;
      while ((newline = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 1);
        if (!line.trim()) continue;
        try { handle(JSON.parse(line)); } catch { /* not a protocol line */ }
      }
      return undefined;
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => { if (stderr.length < 4_000) stderr += chunk; });
    child.on('error', (error) => finish(`Script süreci başlatılamadı: ${error.message}`));
    child.on('close', (exitCode, signal) => {
      if (finished || outcome.fatal) return finish(null);
      const memory = /heap out of memory|Allocation failed/u.test(stderr);
      return finish(memory ? 'Script bellek sınırını (256 MB) aştı.' : `Script beklenmedik biçimde sonlandı (${signal || `çıkış kodu ${exitCode}`}).${stderr ? ` ${stderr.trim().split('\n').slice(-2).join(' ')}` : ''}`);
    });
    child.stdin.on('error', () => {});
    child.stdin.end(JSON.stringify({ code, env, requestTimeoutMs }));
  });
}

export default runScript;
