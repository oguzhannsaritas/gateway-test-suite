import { Router } from 'express';
import { asyncRoute, requireSystemAdmin } from '../http.js';

const PAGE_SIZE = 25;

export function adminRoutes({ accounts, collections, coordinator, recorders }) {
  const router = Router();
  const tests = collections('Tests');
  const runs = collections('Test Runs');
  router.use(requireSystemAdmin);
  router.use((_request, response, next) => {
    response.set('Cache-Control', 'no-store');
    next();
  });

  router.get('/directory', asyncRoute(async (_request, response) => {
    response.json(await accounts.adminDirectory());
  }));

  router.put('/users/:id/remote-recorder', asyncRoute(async (request, response) => {
    const saved = await accounts.setRemoteRecorder(request.params.id, request.body?.allowed);
    // Taking the permission away also ends a browser that person is using from another computer.
    const session = recorders.forUser(saved.id);
    if (!saved.remoteRecorder && session.status().remote) await session.stop();
    response.json(saved);
  }));

  const scope = async (request) => {
    const workspaceId = typeof request.query.workspace === 'string' ? request.query.workspace : '';
    if (workspaceId) await accounts.adminWorkspace(workspaceId);
    return workspaceId ? { workspaceId } : {};
  };

  router.get('/overview', asyncRoute(async (request, response) => {
    const filter = await scope(request);
    const { users, workspaces } = await accounts.adminDirectory();
    const [saved, rows] = await Promise.all([
      tests.find(filter, { fields: ['workspaceId'] }), runs.find(filter, { fields: ['userId', 'startedBy', 'status'] }),
    ]);
    const workspaceOwners = new Map(workspaces.map((workspace) => [workspace.id, workspace.owner.id]));
    const savedByOwner = new Map();
    for (const test of saved) {
      const owner = workspaceOwners.get(test.workspaceId);
      if (owner) savedByOwner.set(owner, (savedByOwner.get(owner) || 0) + 1);
    }
    const counts = new Map(users.map((user) => [user.id, { total: 0, passed: 0, failed: 0 }]));
    const byUsername = new Map(users.map((user) => [user.username, user.id]));
    let passed = 0;
    let failed = 0;
    for (const row of rows) {
      const bucket = counts.get(row.userId ?? byUsername.get(row.startedBy));
      if (bucket) {
        bucket.total += 1;
        if (row.status === 'passed' || row.status === 'failed') bucket[row.status] += 1;
      }
      if (row.status === 'passed') passed += 1;
      if (row.status === 'failed') failed += 1;
    }
    response.json({
      totals: {
        users: users.length, tests: saved.length, runs: rows.length, passed, failed,
        running: filter.workspaceId ? coordinator.activeCount(filter.workspaceId)
          : workspaces.reduce((total, workspace) => total + coordinator.activeCount(workspace.id), 0),
      },
      users: users.map((user) => ({ ...user, savedTests: savedByOwner.get(user.id) || 0, runs: counts.get(user.id) })),
    });
  }));

  router.get('/:catalog(tests|runs)', asyncRoute(async (request, response) => {
    const isRuns = request.params.catalog === 'runs';
    const collection = isRuns ? runs : tests;
    const filter = await scope(request);
    const total = await collection.count(filter);
    const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    const page = Math.min(pages, Math.max(1, Number.parseInt(request.query.page, 10) || 1));
    const fields = isRuns
      ? ['runId', 'scenario', 'type', 'status', 'startedAt', 'startedBy', 'workspaceId']
      : ['name', 'type', 'updatedAt', 'workspaceId'];
    const sort = isRuns ? { startedAt: -1, workspaceId: 1, runId: 1 } : { name: 1, workspaceId: 1 };
    const entries = await collection.find(filter, { fields, sort, skip: (page - 1) * PAGE_SIZE, limit: PAGE_SIZE });
    response.json({ entries, total, page, pages });
  }));

  return router;
}
