#!/usr/bin/env node
/**
 * Run backend test scripts from a terminal or CI with the same engine as the
 * panel, so a script can live in the backend repository next to the code.
 *
 *   npm run api-test -- tests/apps.test.js --env-file .env.staging
 *   npm run api-test -- tests/*.test.js --env core_url=http://localhost:8000/api/v1
 */
import fs from 'node:fs';
import path from 'node:path';
import { runScript } from '../server/services/script-runner.js';
import { isSensitiveFieldName } from '../server/utils/redaction.js';

const args = process.argv.slice(2);
const files = [];
const env = {};
let timeoutSec = 120;

function usage(message) {
  if (message) console.error(`Hata: ${message}\n`);
  console.error('Kullanım: npm run api-test -- <script.js|script.py|suite_test.go …> [--env-file dosya] [--env ad=değer] [--timeout saniye]');
  process.exit(2);
}

function loadEnvFile(file) {
  if (!fs.existsSync(file)) usage(`${file} bulunamadı.`);
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/u)) {
    const match = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/u);
    if (match && !line.trim().startsWith('#')) env[match[1]] = match[2].replace(/^(['"])(.*)\1$/u, '$2');
  }
}

for (let index = 0; index < args.length; index += 1) {
  const arg = args[index];
  if (arg === '--env-file') loadEnvFile(args[index += 1] || usage('--env-file bir dosya ister.'));
  else if (arg === '--env') {
    const pair = args[index += 1] || usage('--env ad=değer ister.');
    const separator = pair.indexOf('=');
    if (separator < 1) usage(`--env ad=değer biçiminde olmalı: ${pair}`);
    env[pair.slice(0, separator)] = pair.slice(separator + 1);
  } else if (arg === '--timeout') timeoutSec = Number(args[index += 1]) || usage('--timeout saniye ister.');
  else if (arg === '-h' || arg === '--help') usage();
  else if (arg.startsWith('-')) usage(`Bilinmeyen seçenek: ${arg}`);
  else files.push(arg);
}
if (!files.length) usage('En az bir script dosyası ver.');

const color = process.stdout.isTTY ? (code, text) => `\x1b[${code}m${text}\x1b[0m` : (_code, text) => text;
const secrets = Object.entries(env).filter(([key, value]) => isSensitiveFieldName(key) && String(value).length >= 6).map(([, value]) => String(value));
const mask = (text) => secrets.sort((a, b) => b.length - a.length).reduce((output, secret) => output.split(secret).join('[REDACTED]'), String(text));

let failed = 0;
let passed = 0;
let skipped = 0;
for (const file of files) {
  if (!fs.existsSync(file)) { console.error(color(31, `✗ ${file} bulunamadı`)); failed += 1; continue; }
  console.log(`\n${color(1, path.relative(process.cwd(), path.resolve(file)))}`);
  const outcome = await runScript({
    language: file.endsWith('.py') ? 'python' : file.endsWith('.go') ? 'go' : 'javascript',
    code: fs.readFileSync(file, 'utf8'),
    env,
    allowNative: true,
    timeoutMs: timeoutSec * 1_000,
    onEvent: (event) => {
      if (event.type === 'secret') secrets.push(event.value);
      if (event.type !== 'test') return;
      if (event.status === 'passed') { passed += 1; console.log(`  ${color(32, '✓')} ${mask(event.name)} ${color(2, `${event.durationMs} ms`)}`); }
      else if (event.status === 'skipped') { skipped += 1; console.log(`  ${color(33, '-')} ${mask(event.name)} ${color(2, 'atlandı')}`); }
      else {
        failed += 1;
        console.log(`  ${color(31, '✗')} ${mask(event.name)}\n      ${color(31, mask(event.error))}`);
        const last = event.exchanges.at(-1);
        if (last) console.log(color(2, `      son istek: ${last.request.method} ${mask(last.request.url)} → ${last.response?.status ?? last.error}`));
      }
      for (const line of event.logs) console.log(color(2, `      ${mask(line)}`));
    },
  });
  if (outcome.fatal) { failed += 1; console.log(`  ${color(31, '✗')} ${mask(outcome.fatal)}`); }
}
console.log(`\n${passed} geçti · ${failed} başarısız${skipped ? ` · ${skipped} atlandı` : ''}`);
process.exit(failed ? 1 : 0);
