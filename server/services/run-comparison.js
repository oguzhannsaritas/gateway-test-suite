/** Runs that produced a verdict. A run that never started has no timings to compare. */
const COMPLETED = new Set(['passed', 'failed']);
export const COMPARISON_WINDOW = 10;

/** Smaller changes than these are noise on a shared network. */
const MIN_CHANGE_PCT = 25;
const MIN_CHANGE_MS = 150;

const finite = (value) => (value === null || value === undefined || value === '' || !Number.isFinite(Number(value)) ? null : Number(value));
const average = (values) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null);
const round = (value) => (value === null ? null : Math.round(value * 10) / 10);

const METRICS = [
  { key: 'loadMs', label: 'Sayfa yüklenmesi', unit: 'ms' },
  { key: 'ttfbMs', label: 'İlk yanıt (TTFB)', unit: 'ms' },
  { key: 'fcpMs', label: 'İlk içerik (FCP)', unit: 'ms' },
  { key: 'p50Ms', label: 'p50 yanıt süresi', unit: 'ms' },
  { key: 'p95Ms', label: 'p95 yanıt süresi', unit: 'ms' },
  { key: 'p99Ms', label: 'p99 yanıt süresi', unit: 'ms' },
  { key: 'errorRatePct', label: 'Hata oranı', unit: '%' },
  { key: 'requestsPerSecond', label: 'Saniyedeki istek', unit: '/sn', higherIsBetter: true },
];

export function runDuration(run) {
  const elapsed = Date.parse(run.finishedAt) - Date.parse(run.startedAt);
  return Number.isFinite(elapsed) && elapsed >= 0 ? elapsed : null;
}

/** better | worse | same | null (nothing to compare with). */
export function trendOf(current, baseline, { unit = 'ms', higherIsBetter = false } = {}) {
  if (current === null || baseline === null) return { changePct: null, trend: null };
  const difference = current - baseline;
  const changePct = baseline ? round((difference / baseline) * 100) : null;
  const significant = unit === 'ms'
    ? Math.abs(difference) >= MIN_CHANGE_MS && Math.abs(changePct ?? 100) >= MIN_CHANGE_PCT
    : unit === '%' ? Math.abs(difference) >= 1
      : Math.abs(changePct ?? 100) >= MIN_CHANGE_PCT;
  if (!significant) return { changePct, trend: 'same' };
  return { changePct, trend: (difference > 0) === higherIsBetter ? 'better' : 'worse' };
}

const environmentOf = (run) => run.environment?.id || null;

/** Earlier completed runs of the same test in the same environment, newest first. */
export function comparableRuns(run, history, limit = COMPARISON_WINDOW) {
  return history
    .filter((item) => item.runId !== run.runId && item.scenario === run.scenario && COMPLETED.has(item.status)
      && environmentOf(item) === environmentOf(run) && String(item.startedAt) < String(run.startedAt))
    .sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)))
    .slice(0, limit);
}

/** API tests and requests carry the name the author gave them; browser steps are described by action and target. */
const stepName = (step) => String(step.name || [step.testButton, step.selectedStep].filter(Boolean).join(' · ') || step.stepId || '');
// Ids are positional in scripts and change when a test is inserted above, so match by name.
const stepKey = (step) => stepName(step);

/** Give repeated steps (five speed samples, the same click twice) their own identity. */
function keyedSteps(run) {
  const seen = new Map();
  return (run.steps || []).map((step) => {
    const base = stepKey(step);
    const occurrence = (seen.get(base) || 0) + 1;
    seen.set(base, occurrence);
    return { key: `${base}#${occurrence}`, step, occurrence };
  });
}

/** Mean of a metric over the steps that measured it: a speed test has one set per sample. */
function metricOf(run, key) {
  return average((run.steps || []).map((step) => finite(step.metrics?.[key])).filter((value) => value !== null));
}

/** How one run differs from the test's previous runs. */
export function compareRun(run, history) {
  const earlier = comparableRuns(run, history);
  const previous = earlier[0] || null;
  const compared = COMPLETED.has(run.status);
  const summary = (item) => ({ runId: item.runId, status: item.status, startedAt: item.startedAt, durationMs: runDuration(item) });

  const earlierSteps = earlier.map((item) => new Map(keyedSteps(item).map((entry) => [entry.key, entry.step])));
  const steps = !compared ? [] : keyedSteps(run).map(({ key, step, occurrence }) => {
    const before = earlierSteps[0]?.get(key) || null;
    const passedBefore = earlierSteps.map((items) => items.get(key)).filter((item) => item?.status === 'passed');
    const durationMs = ['passed', 'failed'].includes(step.status) ? finite(step.durationMs) : null;
    const averageMs = round(average(passedBefore.map((item) => finite(item.durationMs)).filter((value) => value !== null)));
    const change = !previous ? null
      : !before ? 'new'
        : before.status === 'passed' && step.status === 'failed' ? 'broken'
          : before.status === 'failed' && step.status === 'passed' ? 'fixed' : null;
    return {
      key,
      name: stepName(step),
      ...(occurrence > 1 ? { occurrence } : {}),
      status: step.status,
      previousStatus: before?.status || null,
      durationMs,
      averageMs,
      // A failed step stops early or waits for a timeout; its time says nothing about speed.
      ...(step.status === 'passed' ? trendOf(durationMs, averageMs) : { changePct: null, trend: null }),
      change,
    };
  });

  const metrics = !compared ? [] : METRICS.flatMap((metric) => {
    const value = metricOf(run, metric.key);
    if (value === null) return [];
    const baseline = average(earlier.map((item) => metricOf(item, metric.key)).filter((item) => item !== null));
    return [{ key: metric.key, label: metric.label, unit: metric.unit, value: round(value), average: round(baseline), ...trendOf(value, baseline, metric) }];
  });

  const durationMs = compared ? runDuration(run) : null;
  const averageMs = round(average(earlier.filter((item) => item.status === 'passed').map(runDuration).filter((value) => value !== null)));
  return {
    run: summary(run),
    previous: previous ? summary(previous) : null,
    // Oldest first, ending with this run: the order a chart reads in.
    history: [...earlier].reverse().concat(compared ? [run] : []).map(summary),
    duration: { value: durationMs, average: averageMs, ...(run.status === 'passed' ? trendOf(durationMs, averageMs) : { changePct: null, trend: null }) },
    steps,
    removed: compared && previous ? [...earlierSteps[0]].filter(([key]) => !steps.some((step) => step.key === key)).map(([, step]) => stepName(step)) : [],
    metrics,
  };
}

export default compareRun;
