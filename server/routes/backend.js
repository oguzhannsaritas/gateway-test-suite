import { Router } from 'express';
import { asyncRoute, httpError, requireWrite } from '../http.js';
import { validateScenario } from '../utils/validation.js';
import { loadOpenApi } from '../services/openapi.js';

/**
 * The backend team's area: environments, and a "try it" endpoint that runs an unsaved draft without touching run history.
 * Saved suites are ordinary scenarios of type `backend`, so they use the
 * shared /tests and /runs endpoints (history, Slack, GitHub automation).
 */
export function backendRoutes({ coordinator }) {
  const router = Router();

  router.get('/backend/environments', asyncRoute(async (request, response) => {
    response.json(await request.workspace.environments.list());
  }));

  router.post('/backend/environments', requireWrite, asyncRoute(async (request, response) => {
    const { id: _ignored, ...body } = request.body || {};
    response.status(201).json(await request.workspace.environments.save(body, { author: request.identity.user.username }));
  }));

  router.put('/backend/environments/:id', requireWrite, asyncRoute(async (request, response) => {
    response.json(await request.workspace.environments.save({ ...(request.body || {}), id: request.params.id }, { author: request.identity.user.username }));
  }));

  router.delete('/backend/environments/:id', requireWrite, asyncRoute(async (request, response) => {
    const inUse = (await request.workspace.scenarios.list())
      .filter((scenario) => scenario.type === 'backend' && scenario.backendConfig.environment === request.params.id)
      .map((scenario) => scenario.name);
    if (inUse.length) {
      throw httpError(`Bu ortamı ${inUse.length} test kullanıyor (${inUse.slice(0, 3).join(', ')}${inUse.length > 3 ? '…' : ''}). Önce o testlerde başka bir ortam seç.`, 409, 'ENVIRONMENT_IN_USE');
    }
    response.json({ success: true, ...(await request.workspace.environments.remove(request.params.id)) });
  }));

  /** Endpoint list of a live OpenAPI document, for generating test skeletons. */
  router.post('/backend/openapi', requireWrite, asyncRoute(async (request, response) => {
    response.json(await loadOpenApi(request.body?.url));
  }));

  /** Run a draft once and return the engine result; nothing is stored. */
  router.post('/backend/try', requireWrite, asyncRoute(async (request, response) => {
    const scenario = validateScenario({ name: 'taslak', type: 'backend', backendConfig: request.body?.backendConfig });
    const environmentId = request.body?.environment || scenario.backendConfig.environment;
    // `only` runs the chain up to and including one request, so its variables resolve.
    const only = request.body?.only ? String(request.body.only) : null;
    if (only && scenario.backendConfig.mode !== 'script') {
      const index = scenario.backendConfig.requests.findIndex((item) => item.id === only);
      if (index < 0) throw httpError('İstek bulunamadı.', 404);
      scenario.backendConfig.requests = scenario.backendConfig.requests.slice(0, index + 1);
    }
    const result = await coordinator.tryBackend({ workspace: request.workspace, identity: request.identity, scenario, environmentId });
    response.json({ status: result.status, startedAt: result.startedAt, finishedAt: result.finishedAt, steps: result.steps, logs: result.logs, error: result.error || null, jenkinsBuildUrl: result.jenkinsBuildUrl });
  }));

  return router;
}

export default backendRoutes;
