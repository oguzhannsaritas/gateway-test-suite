import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { executeScenario } from '../server/services/executor.js';
import { BACKEND_RESULT_PATH } from '../server/services/jenkins-backend.js';

const secretsJson = process.env.GTS_BACKEND_SECRETS;
delete process.env.GTS_BACKEND_SECRETS;

try {
  const { runId, scenario, variables, secretKeys } = JSON.parse(await readFile(process.argv[2], 'utf8'));
  if (!runId || runId !== process.env.RUN_ID || scenario?.type !== 'backend'
      || !Array.isArray(variables) || !Array.isArray(secretKeys)) {
    throw new Error('Invalid run input');
  }

  const secrets = JSON.parse(secretsJson ?? '{}');
  if (!secrets || typeof secrets !== 'object' || Array.isArray(secrets)
      || (secretKeys.length && !secretsJson)
      || secretKeys.some((key) => Object.hasOwn(secrets, key) && typeof secrets[key] !== 'string')) {
    throw new Error('Invalid environment credential');
  }
  const selectedSecrets = secretKeys.map((key) => ({
    key,
    value: Object.hasOwn(secrets, key) ? secrets[key] : '',
    secret: true,
  }));
  const result = await executeScenario(scenario, {
    variables: [...variables, ...selectedSecrets],
    onLog(log) {
      const match = /^(?:▶️|✅|❌|⏭️) Adım (\d+) (başladı|tamamlandı|başarısız|atlandı):/u.exec(log.message);
      if (match) console.log(`GTS_STEP ${runId} ${match[1]} ${match[2]}`);
    },
    allowNative: true,
    requireIsolation: true,
  });
  await mkdir(path.dirname(BACKEND_RESULT_PATH), { recursive: true });
  await writeFile(BACKEND_RESULT_PATH, JSON.stringify({ runId, result }), { mode: 0o600 });
  process.exitCode = result.status === 'passed' ? 0 : 1;
} catch {
  console.error('Backend koşusu hazırlanamadı. Koşu girdisini ve Jenkins ortam kimlik bilgisini kontrol edin.');
  process.exitCode = 2;
}
