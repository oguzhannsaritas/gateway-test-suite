import { ValidationError } from '../utils/validation.js';
import { canWrite } from './accounts.js';

const OFF = Object.freeze({ enabled: false, when: 'all', slack: Object.freeze({ enabled: false, logs: false, screenshots: false, videos: false }) });

const slackChoice = (input) => ({
  enabled: Boolean(input?.enabled),
  logs: Boolean(input?.logs),
  screenshots: Boolean(input?.screenshots),
  videos: Boolean(input?.videos),
});

/** Per-test choice: does an automatic run of this test tell anyone, and how. */
export function normalizeNotify(input, userId) {
  if (typeof input?.enabled !== 'boolean') throw new ValidationError('Haber verme durumu açık veya kapalı olmalı.');
  const when = input.when ?? 'all';
  if (!['all', 'problem'].includes(when)) throw new ValidationError('Haber verme zamanı geçersiz.');
  return { enabled: input.enabled, when, slack: slackChoice(input.slack), userId, updatedAt: new Date().toISOString() };
}

/**
 * The effective choice. Tests saved before this setting existed asked for news
 * by switching on Slack in their GitHub automation, so that still counts.
 */
export function notifyOf(scenario) {
  if (scenario?.notify) return { ...OFF, ...scenario.notify, slack: slackChoice(scenario.notify.slack) };
  const legacy = scenario?.automation;
  if (legacy?.slack?.enabled) return { enabled: true, when: 'all', slack: slackChoice(legacy.slack), userId: legacy.userId };
  return OFF;
}

const OUTCOME = {
  passed: { type: 'success', label: 'başarılı' },
  failed: { type: 'error', label: 'başarısız' },
  error: { type: 'error', label: 'çalıştırılamadı' },
};

/**
 * Reports automatic (scheduled or GitHub-triggered) runs, but only for tests
 * whose owner asked for it. Manual runs are reported by the screen itself.
 */
export function createRunAnnouncer({ accounts, sharing, log = (message) => console.log(`[announce] ${message}`) }) {
  /** Slack messages leave through the account of whoever switched them on, while they may still write here. */
  async function senderFor(userId, workspaceId) {
    const [user, membership] = await Promise.all([accounts.getUser(userId), accounts.membership(workspaceId, userId)]);
    return user && membership && canWrite(membership.role)
      ? { user, userId, workspaceId, role: membership.role } : null;
  }

  return async function announce({ workspace, workspaceId, scenario, run, kind, reason, note }) {
    const notify = notifyOf(scenario);
    if (!notify.enabled || (notify.when === 'problem' && run.status === 'passed')) return false;
    const outcome = OUTCOME[run.status] || OUTCOME.failed;
    await workspace.notifications.add({
      type: outcome.type,
      title: `${kind} test ${outcome.label}`,
      message: [`${scenario.name} · ${reason}`, run.status === 'error' ? run.error : ''].filter(Boolean).join(' · '),
      ...(run.runId ? { runId: run.runId } : {}),
    }).catch((error) => log(`${scenario.name} bildirimi yazılamadı: ${error?.message || error}`));
    if (!notify.slack.enabled) return true;
    try {
      const identity = await senderFor(notify.userId, workspaceId);
      if (!identity) return true;
      const { enabled: _enabled, ...include } = notify.slack;
      await sharing.share({ identity, workspace, run, include: { summary: true, ...include }, note });
    } catch (error) {
      log(`${scenario.name} sonucu Slack'e gönderilemedi: ${error?.message || error}`);
      await workspace.notifications.add({
        type: 'error', title: 'Slack mesajı gönderilemedi', message: `${scenario.name} · ${error?.message || error}`,
        ...(run.runId ? { runId: run.runId } : {}),
      }).catch(() => {});
    }
    return true;
  };
}

export default createRunAnnouncer;
