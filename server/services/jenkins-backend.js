import { httpError } from '../http.js';

export const BACKEND_RESULT_PATH = 'test-results/gateway-backend-result.json';

export async function runBackendOnJenkins({ jenkinsService, workspace, scenario, environmentId, runId, owner, onQueued, onAssigned, onStepProgress }) {
  const environment = environmentId ? await workspace.environments.get(environmentId).catch((error) => {
    if (error.statusCode !== 404) throw error;
    throw httpError('Testin bağlı olduğu ortam silinmiş. Testi açıp bir ortam seç.', 409, 'ENVIRONMENT_MISSING');
  }) : null;
  const rows = environment?.variables || [];
  const secretKeys = rows.filter((row) => row.secret).map((row) => row.key);
  const variables = rows.filter((row) => !row.secret).map(({ key, value }) => ({ key, value }));
  const completion = await jenkinsService.run({
    name: scenario.name,
    runId,
    owner,
    backendCredentialId: secretKeys.length ? `gts-backend-${environment.id}` : '',
    specSource: JSON.stringify({ runId, scenario, variables, secretKeys }),
    onQueued,
    onAssigned,
    onProgress: onStepProgress && ((text) => {
      // Only forward numbered lifecycle markers for this run, never agent output.
      const logs = [];
      for (const line of String(text).split(/\r?\n/u)) {
        const match = /(?:^|\s)GTS_STEP (\S+) (\d+) (başladı|tamamlandı|başarısız|atlandı)\s*$/u.exec(line);
        if (match?.[1] === runId) logs.push({ message: `Adım ${match[2]} ${match[3]}` });
      }
      if (logs.length) onStepProgress(logs);
    }),
  }).catch((error) => {
    if (error.isAxiosError) {
      throw httpError('Jenkins ile bağlantı kurulamadı. Job adresini, erişimi ve servis hesabını kontrol et.', 502, 'JENKINS_CONNECTION_FAILED');
    }
    throw error;
  });
  const manifest = completion.artifacts?.json?.find((item) => item.relativePath === BACKEND_RESULT_PATH)?.json;
  const result = manifest?.result;
  if (manifest?.runId !== runId || result?.scenario !== scenario.name || result?.type !== 'backend'
      || !Array.isArray(result.steps) || !Array.isArray(result.logs) || !['passed', 'failed'].includes(result.status)
      || result.status !== completion.status) {
    throw httpError('Jenkins bu koşuya ait geçerli bir Backend sonucu döndürmedi. Build kaydını kontrol et.', 502, 'JENKINS_BACKEND_RESULT_MISSING');
  }
  return {
    ...result,
    runId,
    executor: 'jenkins',
    jenkinsBuildId: completion.buildId,
    jenkinsBuildUrl: completion.buildUrl,
    environment: environment ? { id: environment.id, name: environment.name } : null,
  };
}
