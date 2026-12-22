import { Router } from 'express';
import { asyncRoute, httpError, requireWrite } from '../http.js';
import { normalizeSchedule } from '../services/schedules.js';
import { normalizeAutomation } from '../services/automation.js';

/** Scenario catalogue and the per-user browser recorder. */
export function testRoutes({ recorders }) {
  const router = Router();
  const truthy = (value) => ['1', 'true', 'yes', 'on'].includes(String(value || '').toLowerCase());

  router.get('/tests', asyncRoute(async (request, response) => {
    // Backend suites live in their own area; the browser-test screens never list them.
    const backend = request.query.scope === 'backend';
    const scenarios = (await request.workspace.scenarios.list()).filter((scenario) => (scenario.type === 'backend') === backend);
    response.json(truthy(request.query.details) ? scenarios : scenarios.map((scenario) => ({
      name: scenario.name,
      type: scenario.type,
      createdBy: scenario.createdBy,
      updatedAt: scenario.updatedAt,
      automated: Boolean(scenario.automation?.enabled),
      ...(backend ? {
        schedule: scenario.schedule || null,
        description: scenario.backendConfig.description,
        environment: scenario.backendConfig.environment,
        language: scenario.backendConfig.language || "javascript",
        requestCount: scenario.backendConfig.requests.length,
        testCount: (String(scenario.backendConfig.script || '').match(/\btest(?:\.only)?\s*\(/gu) || []).length,
        assertionCount: scenario.backendConfig.requests.reduce((sum, item) => sum + item.assertions.length, 0),
        mode: scenario.backendConfig.mode || 'requests',
        author: scenario.author || null,
        updatedByUser: scenario.updatedByUser || null,
      } : {}),
    })));
  }));

  router.get('/tests/:name', asyncRoute(async (request, response) => {
    response.json(await request.workspace.scenarios.get(request.params.name));
  }));

  router.post('/tests', requireWrite, asyncRoute(async (request, response) => {
    // Automation is owned by one member's GitHub and Slack connection, so it is
    // only written through PUT /tests/:name/automation, which binds it to the
    // caller. A plain save keeps the stored automation untouched.
    const { automation: _automation, ...definition } = request.body || {};
    const scenario = await request.workspace.scenarios.save(definition, { author: request.identity.user.username });
    response.status(201).json({ success: true, scenario });
  }));

  router.put('/tests/:name/automation', requireWrite, asyncRoute(async (request, response) => {
    if (request.identity.systemAdmin) throw httpError('Otomasyon ayarını bağlı GitHub hesabı üzerinden düzenle.', 403);
    const automation = normalizeAutomation(request.body, request.identity.userId);
    response.json(await request.workspace.scenarios.setAutomation(request.params.name, automation));
  }));

  router.put('/tests/:name/schedule', requireWrite, asyncRoute(async (request, response) => {
    if (request.identity.systemAdmin) throw httpError('Zamanlama için çalışma alanı hesabını kullan.', 403);
    const schedule = normalizeSchedule(request.body, request.identity.userId);
    response.json(await request.workspace.scenarios.setSchedule(request.params.name, schedule));
  }));

  router.delete('/tests/:name', requireWrite, asyncRoute(async (request, response) => {
    response.json({ success: true, ...(await request.workspace.scenarios.remove(request.params.name)) });
  }));

  const recorder = (request) => {
    if (request.identity.systemAdmin) throw httpError('Tarayıcı kaydı için çalışma alanı hesabıyla giriş yap.', 403);
    return recorders.forUser(request.identity.userId);
  };

  router.get('/recorder', asyncRoute(async (request, response) => {
    response.json({ ...recorder(request).status(), steps: await request.workspace.live.readLive() });
  }));

  router.post('/recorder/start', requireWrite, asyncRoute(async (request, response) => {
    response.status(202).json(await recorder(request).start(request.body || {}));
  }));

  router.post('/recorder/stop', requireWrite, asyncRoute(async (request, response) => {
    response.json(await recorder(request).stop());
  }));

  router.post('/recorder/pause', requireWrite, asyncRoute(async (request, response) => {
    response.json(await recorder(request).pause());
  }));

  router.post('/recorder/resume', requireWrite, asyncRoute(async (request, response) => {
    response.json(await recorder(request).resume());
  }));

  router.post('/recorder/remove-step', requireWrite, asyncRoute(async (request, response) => {
    response.json({ success: true, steps: await recorder(request).removeStep(request.body || {}) });
  }));

  return router;
}
