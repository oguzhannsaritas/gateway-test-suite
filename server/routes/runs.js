import { Router } from 'express';
import { asyncRoute, httpError, requireWrite } from '../http.js';
import { MEDIA_KINDS } from '../services/media.js';
import { buildTrend, lastTests, mostRunTests, todayStats, trendStart } from '../services/stats.js';
import { compareRun } from '../services/run-comparison.js';
import { validateScenarioName } from '../utils/validation.js';

const bounded = (value, fallback, max) => Math.max(1, Math.min(max, Number(value) || fallback));

/** Runs, their evidence, dashboard statistics and notifications. */
export function runRoutes({ coordinator, sharing }) {
  const router = Router();

  router.post('/runs', requireWrite, asyncRoute(async (request, response) => {
    const scenario = await request.workspace.scenarios.get(request.body?.name);
    const detached = request.query.follow === 'true';
    const result = await coordinator.run({
      workspace: request.workspace,
      identity: request.identity,
      scenario,
      mode: request.body?.mode,
      onAccepted: detached ? (receipt) => response.status(202).json(receipt) : undefined,
      // null or '' means "run without an environment"; a missing key means
      // "use the test's saved default".
      environment: request.body && Object.hasOwn(request.body, 'environment')
        ? (request.body.environment ? String(request.body.environment) : null)
        : undefined,
    }).catch(async (error) => {
      if (error?.run) {
        await request.workspace.notifications.add({
          type: 'error', title: 'Test çalıştırılamadı', message: `${scenario.name} · ${error.message}`, runId: error.run.runId,
        }).catch(() => {});
      }
      if (!response.headersSent) throw error;
      // The accepted run exposes its terminal error through the status endpoint.
      return null;
    });
    if (!result) return;
    await request.workspace.notifications.add({
      type: result.status === 'passed' ? 'success' : 'error',
      title: { passed: 'Test başarılı', error: 'Test çalıştırılamadı' }[result.status] || 'Test başarısız',
      message: result.status === 'error' ? `${scenario.name} · ${result.error}`
        : `${scenario.name} ${result.status === 'passed' ? 'başarıyla tamamlandı' : 'başarısız oldu'}`,
      runId: result.runId,
    }).catch(() => {});
    if (!detached) response.json(result);
  }));

  router.get('/runs/active', asyncRoute(async (request, response) => {
    const workspaceId = request.workspace.workspaceId;
    if (request.query.scope === 'backend') return response.json(coordinator.activeBackendRuns(workspaceId));
    response.json(coordinator.snapshot(workspaceId, validateScenarioName(request.query.name), { includePlan: request.query.plan === 'true' }));
  }));

  router.get('/runs', asyncRoute(async (request, response) => {
    const limit = bounded(request.query.limit, 10, 500);
    response.json(lastTests(await request.workspace.history.list(limit), limit));
  }));

  router.get('/runs/:runId', asyncRoute(async (request, response) => {
    const run = await request.workspace.history.findByRunId(request.params.runId);
    if (!run) throw httpError('Koşu bulunamadı.', 404);
    response.json(run);
  }));

  router.get('/runs/:runId/compare', asyncRoute(async (request, response) => {
    const { history } = request.workspace;
    const run = await history.findByRunId(request.params.runId);
    if (!run) throw httpError('Koşu bulunamadı.', 404);
    response.json(compareRun(run, await history.before(run)));
  }));

  router.post('/runs/:runId/share/slack', asyncRoute(async (request, response) => {
    const run = await request.workspace.history.findByRunId(request.params.runId);
    if (!run) throw httpError('Koşu bulunamadı.', 404);
    response.json(await sharing.share({
      identity: request.identity,
      workspace: request.workspace,
      run,
      include: request.body?.include,
      note: request.body?.note,
    }));
  }));

  const STAT_FIELDS = ['runId', 'scenario', 'status', 'startedAt', 'finishedAt'];

  router.get('/dashboard/trend', asyncRoute(async (request, response) => {
    const days = bounded(request.query.days, 14, 90);
    const runs = await request.workspace.history.since(trendStart({ days }), { fields: STAT_FIELDS });
    response.json(buildTrend(runs, { days }));
  }));

  router.get('/dashboard/today', asyncRoute(async (request, response) => {
    const runs = await request.workspace.history.since(trendStart({ days: 1 }), { fields: STAT_FIELDS });
    response.json({
      ...todayStats(runs),
      running: coordinator.activeCount(request.workspace.workspaceId),
    });
  }));

  router.get('/dashboard/most-run', asyncRoute(async (request, response) => {
    response.json(mostRunTests(await request.workspace.history.list(), bounded(request.query.limit, 10, 100)));
  }));

  router.get('/media', asyncRoute(async (request, response) => {
    response.json(await request.workspace.media.listRuns(bounded(request.query.limit, 500, 500)));
  }));

  router.get('/media/:kind/:id', asyncRoute(async (request, response) => {
    const media = MEDIA_KINDS.includes(request.params.kind)
      ? await request.workspace.media.open(request.params.kind, request.params.id)
      : null;
    if (!media) throw httpError('Media not found', 404);
    response.set('Content-Type', media.contentType);
    if (media.length) response.set('Content-Length', String(media.length));
    response.set('Cache-Control', request.identity.systemAdmin ? 'no-store' : 'private, max-age=3600');
    media.stream.once('error', (error) => response.destroy(error)).pipe(response);
  }));

  /** Single and bulk deletion share one endpoint: the body lists the files. */
  router.post('/media/delete', requireWrite, asyncRoute(async (request, response) => {
    const items = Array.isArray(request.body?.items) ? request.body.items.slice(0, 2_000) : [];
    if (!items.length) throw httpError('Silinecek medya seçilmedi.', 400);
    const removed = await request.workspace.media.remove(items);
    await request.workspace.history.detachMedia(removed);
    response.json({ success: true, deleted: removed.length, requested: items.length });
  }));

  router.get('/notifications', asyncRoute(async (request, response) => {
    response.json(await request.workspace.notifications.list());
  }));

  // Notifications are shared by the whole workspace, so visitors cannot clear them.
  router.delete('/notifications/:id', requireWrite, asyncRoute(async (request, response) => {
    await request.workspace.notifications.remove(request.params.id);
    response.json({ success: true, id: request.params.id });
  }));

  return router;
}
