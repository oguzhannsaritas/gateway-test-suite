/**
 * Calendar days are counted in the team's time zone, not UTC: in Istanbul a
 * UTC day would put runs between 00:00 and 03:00 on the previous day.
 */
export const STATS_TIME_ZONE = String(process.env.STATS_TIME_ZONE || 'Europe/Istanbul').trim() || 'Europe/Istanbul';
const formatters = new Map();

function dateKey(value, timeZone = STATS_TIME_ZONE) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  if (!formatters.has(timeZone)) {
    formatters.set(timeZone, new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }));
  }
  return formatters.get(timeZone).format(date);
}

/** The calendar day `offset` days before `key` ("YYYY-MM-DD"). */
function shiftDay(key, offset) {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day - offset)).toISOString().slice(0, 10);
}

/** Earliest instant a trend of `days` days can contain, with a day of slack for time zones. */
export function trendStart({ days = 14, now = new Date() } = {}) {
  return new Date(now.getTime() - (days + 1) * 86_400_000).toISOString();
}

export function buildTrend(history, { days = 14, now = new Date(), timeZone = STATS_TIME_ZONE } = {}) {
  const buckets = new Map();
  const today = dateKey(now, timeZone);
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const key = shiftDay(today, offset);
    buckets.set(key, { date: key, label: key.slice(5), passed: 0, failed: 0, success: 0, failure: 0, total: 0 });
  }
  for (const run of history) {
    const key = dateKey(run.finishedAt || run.startedAt, timeZone);
    const bucket = buckets.get(key);
    if (!bucket) continue;
    bucket.total += 1;
    if (run.status === 'passed') {
      bucket.passed += 1;
      bucket.success += 1;
    }
    if (run.status === 'failed') {
      bucket.failed += 1;
      bucket.failure += 1;
    }
  }
  return [...buckets.values()];
}

export function lastTests(history, limit = 10) {
  return [...history]
    .sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)))
    .slice(0, Math.max(1, Math.min(500, Number(limit) || 10)))
    .map((run) => ({
      ...run,
      name: run.name || run.scenario,
      durationMs: run.durationMs ?? Math.max(
        0,
        new Date(run.finishedAt || run.startedAt).getTime() - new Date(run.startedAt).getTime(),
      ),
    }));
}

export function todayStats(history, now = new Date(), { timeZone = STATS_TIME_ZONE } = {}) {
  const today = dateKey(now, timeZone);
  const runs = history.filter((run) => dateKey(run.startedAt, timeZone) === today);
  const passed = runs.filter((run) => run.status === 'passed').length;
  const failed = runs.filter((run) => run.status === 'failed').length;
  const errored = runs.filter((run) => run.status === 'error').length;
  const running = runs.filter((run) => run.status === 'running').length;
  // A run that never started says nothing about quality, so it does not lower the rate.
  const judged = runs.length - errored;
  return {
    date: today,
    total: runs.length,
    passed,
    failed,
    errored,
    running,
    successRate: judged ? Math.round((passed / judged) * 10_000) / 100 : 0,
  };
}

export function mostRunTests(history, limit = 10) {
  const grouped = new Map();
  for (const run of history) {
    const name = String(run.scenario || 'unknown');
    const row = grouped.get(name) || { scenario: name, name, runs: 0, passed: 0, failed: 0, lastRunAt: null };
    row.runs += 1;
    if (run.status === 'passed') row.passed += 1;
    if (run.status === 'failed') row.failed += 1;
    if (!row.lastRunAt || String(run.startedAt) > row.lastRunAt) row.lastRunAt = run.startedAt;
    grouped.set(name, row);
  }
  return [...grouped.values()].map((row) => ({
    ...row,
    passRate: row.passed + row.failed ? Math.round((row.passed / (row.passed + row.failed)) * 10_000) / 100 : 0,
  }))
    .sort((a, b) => b.runs - a.runs || a.scenario.localeCompare(b.scenario))
    .slice(0, Math.max(1, Math.min(100, Number(limit) || 10)));
}
