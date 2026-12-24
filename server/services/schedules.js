import { randomUUID } from 'node:crypto';
import { ValidationError } from '../utils/validation.js';
import { canWrite } from './accounts.js';
import { createRunAnnouncer } from './run-announcer.js';

export function normalizeSchedule(input, userId, now = new Date()) {
  const intervalHours = Number(input?.intervalHours ?? 1);
  if (!Number.isInteger(intervalHours) || intervalHours < 1 || intervalHours > 24) {
    throw new ValidationError('Çalıştırma aralığı 1 ile 24 arasında tam saat olmalı.');
  }
  if (typeof input?.enabled !== 'boolean') throw new ValidationError('Zamanlama durumu açık veya kapalı olmalı.');
  return {
    enabled: input.enabled, intervalHours, userId, revision: randomUUID(),
    updatedAt: now.toISOString(),
    nextRunAt: input.enabled ? new Date(now.getTime() + intervalHours * 3_600_000).toISOString() : null,
  };
}

/** Persistent interval schedules, independent of GitHub connections. */
export function createScheduleService({ scenarios, state, accounts, workspaces, coordinator, sharing, announce,
  now = () => new Date(), intervalMs = 30_000,
  log = (message) => console.log(`[schedule] ${message}`),
}) {
  state.ensureIndex({ scheduleId: 1 }, { unique: true });
  const report = announce || createRunAnnouncer({ accounts, sharing, log });
  let timer;
  let running = false;
  // Schedules whose run is still going. A long run must not hold the polling
  // lock: other workspaces' schedules keep firing while it works.
  const inFlight = new Set();
  // Thrown before any request is sent, so giving the slot back is safe.
  const NOT_STARTED = new Set(['RUN_IN_PROGRESS', 'RUN_LIMIT_REACHED']);

  /** Claim a due slot; resolves to a function that performs the run, or null. */
  async function claim(scenario) {
    const schedule = scenario.schedule;
    const user = await accounts.getUser(schedule.userId);
    if (!user) return;
    const membership = await accounts.membership(scenario.workspaceId, user.id);
    if (!membership || !canWrite(membership.role)) return;
    const key = { scheduleId: `${scenario.workspaceId}:${scenario.name}` };
    if (inFlight.has(key.scheduleId) || coordinator.snapshot(scenario.workspaceId, scenario.name).active) return null;
    let cursor = await state.findOne(key);
    if (!cursor) {
      cursor = { ...key, revision: schedule.revision, nextRunAt: schedule.nextRunAt };
      try { await state.insert(cursor); } catch (error) { if (error.code === 11000) return; throw error; }
    }
    if (cursor.revision !== schedule.revision) {
      const updated = await state.patch({ ...key, revision: cursor.revision }, {
        revision: schedule.revision, nextRunAt: schedule.nextRunAt,
      });
      if (!updated) return;
      cursor = { ...cursor, revision: schedule.revision, nextRunAt: schedule.nextRunAt };
    }
    const due = Date.parse(cursor.nextRunAt);
    const currentTime = now().getTime();
    if (!Number.isFinite(due) || currentTime < due) return;
    // Recheck saved settings before claiming: a disabled or deleted test must not run.
    const latest = await scenarios.findOne({ workspaceId: scenario.workspaceId, name: scenario.name });
    if (!latest?.schedule?.enabled || latest.schedule.revision !== schedule.revision) return;
    const period = schedule.intervalHours * 3_600_000;
    const nextRunAt = new Date(due + (Math.floor((currentTime - due) / period) + 1) * period).toISOString();
    // Compare-and-set advances the cursor before any side-effecting HTTP requests.
    // An uncertain/failed run is never automatically submitted a second time.
    if (!await state.patch({ ...key, revision: schedule.revision, nextRunAt: cursor.nextRunAt }, {
      nextRunAt, lastAttemptAt: now().toISOString(),
    })) return null;
    inFlight.add(key.scheduleId);
    const identity = { user, userId: user.id, workspaceId: scenario.workspaceId, role: membership.role };
    const workspace = workspaces.forIdentity(identity);
    const { workspaceId: _workspaceId, ...definition } = latest;
    return async () => {
      try {
        let result;
        try {
          // Automatic runs are announced per test below, not by the account-wide Slack preference.
          result = await coordinator.run({ workspace, identity, scenario: definition, notify: false,
            trigger: { type: 'schedule', intervalHours: schedule.intervalHours, scheduledAt: cursor.nextRunAt } });
        } catch (error) {
          if (NOT_STARTED.has(error?.code)) {
            // Nothing was sent: hand the slot back so the next pass retries it.
            await state.patch({ ...key, revision: schedule.revision, nextRunAt }, { nextRunAt: cursor.nextRunAt }).catch(() => {});
            log(`${scenario.name} şimdi başlatılamadı, tekrar denenecek: ${error.message}`);
            return;
          }
          log(`${scenario.name} çalıştırılamadı: ${error.message}`);
          const at = now().toISOString();
          result = error.run || { scenario: scenario.name, status: 'error', error: error.message, startedAt: at, finishedAt: at, steps: [], logs: [] };
        }
        await report({
          workspace, workspaceId: scenario.workspaceId, scenario: latest, run: result, kind: 'Zamanlanmış',
          reason: `${schedule.intervalHours} saatte bir`, note: `Zamanlanmış koşu · ${schedule.intervalHours} saatte bir.`,
        }).catch((error) => log(`${scenario.name} sonucu bildirilemedi: ${error.message}`));
      } finally {
        inFlight.delete(key.scheduleId);
      }
    };
  }

  /**
   * One pass. The lock covers only finding and claiming due slots; the runs
   * continue on their own. The returned promise settles when this pass's
   * runs finish, which tests and manual triggers can await.
   */
  async function tick() {
    if (running) return;
    running = true;
    let launched = [];
    try {
      const due = await scenarios.find({ type: 'backend', 'schedule.enabled': true });
      const claimed = await Promise.all(due.map((scenario) => claim(scenario).catch((error) => { log(error.message); return null; })));
      launched = claimed.filter(Boolean).map((launch) => launch().catch((error) => log(error.message)));
    } finally { running = false; }
    await Promise.all(launched);
  }
  function start() {
    if (timer) return;
    void tick().catch((error) => log(error.message));
    timer = setInterval(() => { void tick().catch((error) => log(error.message)); }, intervalMs);
    timer.unref?.();
  }
  function stop() { clearInterval(timer); timer = null; }
  return { tick, start, stop };
}
