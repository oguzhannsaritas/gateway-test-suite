import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const pythonRunner = fileURLToPath(new URL('../runner/python-suite.py', import.meta.url));
const outputLimit = 4 * 1024 * 1024;

export async function runNativeScript({ language, code, env, timeoutMs, onEvent }) {
  const outcome = { tests: [], setup: null, fatal: null, secrets: [], isolated: false };
  const directory = await mkdtemp(path.join(tmpdir(), 'gateway-testsuite-'));
  const source = language === 'python' ? 'suite.py' : 'suite_test.go';
  const environmentFile = path.join(directory, 'environment.json');
  try {
    await Promise.all([
      writeFile(path.join(directory, source), code, { mode: 0o600 }),
      writeFile(environmentFile, JSON.stringify(env), { mode: 0o600 }),
    ]);
    const runtime = language === 'python' ? 'python3' : 'go';
    const args = language === 'python' ? ['-I', pythonRunner, source] : ['test', '-vet=off', '-count=1', '-json', source];
    return await collectResults(runtime, args, {
      cwd: directory,
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        PATH: process.env.PATH || '/usr/bin:/bin',
        HOME: directory,
        TMPDIR: directory,
        GTS_TEST_ENV: environmentFile,
        GOCACHE: path.join(directory, 'go-cache'),
        GOPROXY: 'off',
        GOTOOLCHAIN: 'local',
        CGO_ENABLED: '0',
        GOFLAGS: '-p=2',
      },
    }, { language, timeoutMs, onEvent, outcome });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

function collectResults(runtime, args, options, { language, timeoutMs, onEvent, outcome }) {
  return new Promise((resolve) => {
    const child = spawn(runtime, args, options);
    const logs = new Map();
    let stdout = '';
    let diagnostics = '';
    let bytes = 0;
    let settled = false;
    let finished = false;

    const emitTest = (event) => {
      const test = { ...event, type: 'test', id: `script-${outcome.tests.length + 1}`, exchanges: [] };
      outcome.tests.push(test);
      onEvent?.(test);
    };
    const appendDiagnostic = (line) => { diagnostics = (diagnostics + line).slice(-4000); };
    const handle = (line) => {
      let event;
      try { event = JSON.parse(line); } catch { appendDiagnostic(line + '\n'); return; }
      if (!event || typeof event !== 'object') return;
      if (language === 'python') {
        if (event.type === 'test' && typeof event.name === 'string' && Array.isArray(event.logs)
          && ['passed', 'failed', 'skipped'].includes(event.status)) emitTest(event);
        else if (event.type === 'setup' && Array.isArray(event.logs)) outcome.setup = { ...event, exchanges: [] };
        else if (event.type === 'fatal' && typeof event.error === 'string') outcome.fatal = event.error;
        else if (event.type === 'done') finished = true;
        return;
      }
      const testName = event.Test;
      if (typeof event.Output === 'string') {
        if (testName) {
          const lines = logs.get(testName) || [];
          if (lines.length < 200) lines.push(event.Output.trimEnd());
          logs.set(testName, lines);
        } else appendDiagnostic(event.Output);
      }
      const status = { pass: 'passed', fail: 'failed', skip: 'skipped' }[event.Action];
      if (!testName || !status) return;
      const lines = logs.get(testName) || [];
      emitTest({ name: testName, status, error: status === 'failed' ? lines.join('\n') || 'Go test failed.' : null,
        durationMs: Math.round((event.Elapsed || 0) * 1000), logs: lines });
      logs.delete(testName);
    };

    const killGroup = () => {
      if (!child.pid) return;
      try { process.kill(-child.pid, 'SIGKILL'); } catch (error) {
        if (error.code !== 'ESRCH') child.kill('SIGKILL');
      }
    };
    const finish = (fatal) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (fatal && !outcome.fatal) outcome.fatal = fatal;
      killGroup();
      resolve(outcome);
    };
    child.once('exit', () => killGroup());

    const timer = setTimeout(() => finish(`Script timed out after ${Math.round(timeoutMs / 1000)} seconds.`), timeoutMs);
    const consume = (chunk) => {
      bytes += Buffer.byteLength(chunk);
      if (bytes > outputLimit) { finish('Script exceeded the output limit.'); return false; }
      return !settled;
    };
    child.stdout.setEncoding('utf8').on('data', (chunk) => {
      if (!consume(chunk)) return;
      stdout += chunk;
      let newline;
      while ((newline = stdout.indexOf('\n')) >= 0) {
        const line = stdout.slice(0, newline);
        stdout = stdout.slice(newline + 1);
        if (line) handle(line);
      }
    });
    child.stderr.setEncoding('utf8').on('data', (chunk) => { if (consume(chunk)) appendDiagnostic(chunk); });
    child.on('error', () => finish(`Jenkins agent could not start ${runtime}. Check the agent runtime and PATH.`));
    child.on('close', (status) => {
      if (settled) return;
      if (stdout.trim()) handle(stdout);
      if (outcome.fatal || (language === 'python' && finished && status === 0)) return finish();
      if (language === 'go' && outcome.tests.length && (status === 0 || (status === 1 && outcome.tests.some((item) => item.status === 'failed')))) return finish();
      finish(diagnostics.trim() || 'The script ended before reporting its test results.');
    });
  });
}
