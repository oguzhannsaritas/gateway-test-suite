import { randomUUID } from 'node:crypto';
import { ValidationError } from '../utils/validation.js';
import { canWrite } from './accounts.js';
import { createRunAnnouncer } from './run-announcer.js';

const BRANCH = /^[A-Za-z0-9._\/-]{1,200}$/u;

/** Sanitize the per-scenario automation settings sent by the UI. */
export function normalizeAutomation(input, userId) {
  const branches = [...new Set((Array.isArray(input?.branches) ? input.branches : []).map((branch) => String(branch).trim()).filter(Boolean))];
  if (branches.some((branch) => !BRANCH.test(branch))) throw new ValidationError('Dal adı geçersiz.');
  if (branches.length > 20) throw new ValidationError('En fazla 20 dal seçilebilir.');
  const trigger = input?.trigger ?? 'push';
  if (!['push', 'actions'].includes(trigger)) throw new ValidationError('Tetikleyici geçersiz.');
  let workflow = null;
  if (trigger === 'actions' && branches.length) {
    const id = Number(input?.workflow?.id);
    if (!Number.isSafeInteger(id) || id <= 0) throw new ValidationError('GitHub Actions iş akışını seç.');
    workflow = { id, name: String(input.workflow.name || '').trim().slice(0, 200) };
  }
  const slack = input?.slack || {};
  return {
    enabled: branches.length > 0,
    branches,
    trigger,
    workflow,
    slack: {
      enabled: Boolean(slack.enabled),
      logs: Boolean(slack.logs),
      screenshots: Boolean(slack.screenshots),
      videos: Boolean(slack.videos),
    },
    userId,
    updatedAt: new Date().toISOString(),
  };
}

// "#" cannot occur in a branch name we accept, so the two kinds of watch on
// one branch never share a state row.
const WORKFLOW_WATCH = /^(.+)#workflow:(\d+)$/u;

/** The state rows a test follows: a branch head, or a workflow on that branch. */
function watchesOf(automation) {
  if (automation?.trigger !== 'actions') return automation?.branches || [];
  return automation.workflow?.id ? automation.branches.map((branch) => `${branch}#workflow:${automation.workflow.id}`) : [];
}

function parseWatch(watch) {
  const match = WORKFLOW_WATCH.exec(watch);
  return match ? { branch: match[1], workflowId: Number(match[2]) } : { branch: watch, workflowId: null };
}

/**
 * Re-runs the tests that chose it when a watched GitHub branch receives a new
 * commit, or when a chosen GitHub Actions workflow succeeds on that branch.
 *
 * Branch heads are polled, so this works behind a firewall and on a laptop
 * where GitHub could never deliver a webhook. The first sighting of a branch
 * only records its head; runs start from the next change.
 */
export function createAutomationService({
  scenarios,
  state,
  accounts,
  workspaces,
  coordinator,
  sharing,
  github,
  secretBox,
  announce,
  intervalMs = Math.max(15_000, Number(process.env.GITHUB_POLL_INTERVAL_MS) || 60_000),
  log = (message) => console.log(`[automation] ${message}`),
} = {}) {
  state.ensureIndex({ userId: 1, repository: 1, branch: 1 }, { unique: true });
  const report = announce || createRunAnnouncer({ accounts, sharing, log });
  let timer = null;
  let running = false;
  // Runs are chained per user (a deploy must not start every scenario at once)
  // but no longer hold the polling lock, so one long run cannot stall the
  // GitHub checks of every other workspace.
  const queues = new Map();
  const scheduled = new Set();
  function enqueue(userId, task) {
    const next = (queues.get(userId) || Promise.resolve()).then(task, task);
    const settled = next.catch(() => {});
    queues.set(userId, settled);
    void settled.then(() => { if (queues.get(userId) === settled) queues.delete(userId); });
    return settled;
  }

  // A branch document holds both its observed head and its outstanding jobs.
  // Changing both in one write prevents a new commit from losing older work.
  // Legacy cursors have only sha; their first head change initializes the queue.
  const version = (row) => row.revision ? { revision: row.revision } : { sha: row.sha };
  async function changePending(key, watchId, edit) {
    for (;;) {
      const row = await state.findOne(key);
      if (!row || row.watchId !== watchId) return false;
      const pending = edit(row.pending || []);
      if (!pending) return false;
      if (await state.patch({ ...key, ...version(row) }, { pending, revision: randomUUID() })) return true;
    }
  }

  async function runScenario(key, watchId, job) {
    const { branch: watch, repository, userId } = key;
    const { branch, workflowId } = parseWatch(watch);
    const { workspaceId, name, head } = job;
    // Consume before dispatch: even another poller or a restart must not
    // replay a run whose Jenkins/local execution might already have begun.
    const claimed = await changePending(key, watchId, (items) => items.some((item) => item.id === job.id)
      ? items.filter((item) => item.id !== job.id) : null);
    if (!claimed) return;
    let current;
    try {
      current = await Promise.all([
        accounts.getUser(userId), accounts.membership(workspaceId, userId), scenarios.findOne({ workspaceId, name }),
      ]);
    } catch (error) {
      // A storage lookup failed before dispatch; no test could have started.
      await changePending(key, watchId, (items) => [...items, job]);
      throw error;
    }
    const [user, membership, scenario] = current;
    const settings = scenario?.automation;
    if (!membership || !canWrite(membership.role) || user?.connections?.github?.repository !== repository
      || !settings?.enabled || settings.userId !== userId || !watchesOf(settings).includes(watch)
      || (job.createdAt != null && scenario.createdAt !== job.createdAt)) return;

    const identity = { user, userId, workspaceId, role: membership.role };
    const workspace = workspaces.forIdentity(identity);
    const { workspaceId: _workspaceId, ...definition } = scenario;
    const source = workflowId ? `${settings.workflow.name || 'GitHub Actions'} (${branch})` : `${repository}@${branch}`;
    let result;
    try {
      result = await coordinator.run({
        workspace, identity, scenario: definition,
        trigger: { type: 'github', repository, branch, sha: head.sha, message: head.message, ...(workflowId ? { workflow: settings.workflow } : {}) },
        notify: false,
      });
    } catch (error) {
      if (['RUN_IN_PROGRESS', 'RUN_LIMIT_REACHED'].includes(error?.code)) {
        // These rejections happen before execution. Only this job is retried.
        await changePending(key, watchId, (items) => [...items, job]);
        return;
      }
      log(`${name} (${branch}) çalıştırılamadı: ${error?.message || error}`);
      const now = new Date().toISOString();
      result = error?.run || { scenario: name, status: 'error', error: error?.message || String(error), startedAt: now, finishedAt: now, steps: [], logs: [] };
    }
    const commit = `${head.sha.slice(0, 7)}${head.message ? ` · ${head.message}` : ''}`;
    await report({
      workspace,
      workspaceId,
      scenario,
      run: result,
      kind: 'Otomatik',
      reason: workflowId ? `${source} tamamlandı` : `${source} güncellendi`,
      note: workflowId
        ? `${repository} deposunda "${settings.workflow.name}" iş akışı ${branch} dalında başarıyla bitti (${commit}).`
        : `${repository} deposunun ${branch} dalı güncellendi (${commit}).`,
    }).catch((error) => log(`${scenario.name} (${branch}) sonucu bildirilemedi: ${error?.message || error}`));
  }

  async function recordHead(key, seen, head, list) {
    const checkedAt = new Date().toISOString();
    // What "new" means differs per watch: a commit, or a workflow run.
    const position = head.cursor || head.sha;
    if (!seen) {
      try {
        await state.insert({ ...key, sha: position, checkedAt, watchId: randomUUID(), revision: randomUUID(), pending: [] });
      } catch (error) { if (error.code !== 11000) throw error; }
      return;
    }
    if (seen.sha === position) return;
    const jobs = list.filter((item) => watchesOf(item.automation).includes(key.branch)).map((item) => ({
      id: randomUUID(), workspaceId: item.workspaceId, name: item.name, createdAt: item.createdAt, head,
    }));
    let row = seen;
    // A worker may change pending while GitHub responds. Merge that change,
    // but never overwrite a newer observation or a newly connected watch.
    while (row && row.sha === seen.sha && row.watchId === seen.watchId) {
      if (await state.patch({ ...key, ...version(row) }, {
        sha: position, checkedAt, watchId: row.watchId || randomUUID(),
        revision: randomUUID(), pending: [...(row.pending || []), ...jobs],
      })) return;
      row = await state.findOne(key);
    }
  }

  /**
   * One polling pass. Exposed for tests and for a manual "check now"; the
   * returned promise settles when the runs this pass started have finished.
   */
  async function tick() {
    if (running) return;
    running = true;
    const launched = [];
    try {
      const automated = await scenarios.find({ 'automation.enabled': true });
      const watched = new Set();
      const byUser = new Map();
      for (const scenario of automated) {
        const userId = scenario.automation?.userId;
        if (!userId) continue;
        if (!byUser.has(userId)) byUser.set(userId, []);
        byUser.get(userId).push(scenario);
      }
      for (const [userId, list] of byUser) {
        const user = await accounts.getUser(userId);
        const connection = user?.connections?.github;
        const token = connection ? secretBox.open(connection.token) : null;
        if (!token) continue;
        const branches = new Set(list.flatMap((scenario) => watchesOf(scenario.automation)));
        for (const branch of branches) watched.add(JSON.stringify([userId, connection.repository, branch]));
        for (const branch of branches) {
          const key = { userId, repository: connection.repository, branch };
          const seen = await state.findOne(key);
          let head;
          try {
            const { branch: name, workflowId } = parseWatch(branch);
            const target = { token, repository: connection.repository, branch: name };
            // A workflow that never succeeded yet still gets a baseline, so its first success counts.
            head = workflowId
              ? await github.latestWorkflowRun({ ...target, workflowId }) || { cursor: 'none', sha: '', message: '' }
              : await github.branchHead(target);
          } catch (error) {
            log(`${connection.repository}@${branch} okunamadı: ${error?.message || error}`);
            continue;
          }
          await recordHead(key, seen, head, list);
        }
      }
      // Forget heads of branches nobody watches any more, so adding a branch
      // back later starts with a fresh first sighting instead of an instant run.
      for (const row of await state.find({})) {
        const { userId, repository, branch, watchId } = row;
        const key = { userId, repository, branch };
        if (!watched.has(JSON.stringify([userId, repository, branch]))) {
          await state.remove({ ...key, ...version(row) });
          continue;
        }
        for (const job of row.pending || []) {
          if (scheduled.has(job.id)) continue;
          scheduled.add(job.id);
          launched.push(enqueue(userId, async () => {
            try { await runScenario(key, watchId, job); }
            catch (error) { log(error?.message || String(error)); }
            finally { scheduled.delete(job.id); }
          }));
        }
      }
    } finally {
      running = false;
    }
    await Promise.all(launched);
  }

  function start() {
    if (timer) return;
    timer = setInterval(() => { void tick().catch((error) => log(error?.message || String(error))); }, intervalMs);
    timer.unref?.();
  }

  function stop() {
    clearInterval(timer);
    timer = null;
  }

  return { tick, start, stop };
}

export default createAutomationService;
