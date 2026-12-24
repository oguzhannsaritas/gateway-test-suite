/**
 * Run history of one workspace. Results reach this store only after their
 * artifacts were ingested, so every screenshot/video value is a media URL.
 */
export function createRunHistoryStore({ runs, maxEntries = 1_000 }) {
  const list = (limit = maxEntries) => runs.find({}, { sort: { startedAt: -1 }, limit: Math.min(limit, maxEntries) });

  async function add(result) {
    await runs.upsert({ runId: result.runId }, result);
    return result;
  }

  /** Runs started since an ISO instant, without the list cap: dashboard counts need all of them. */
  const since = (startedAt, { fields } = {}) => runs.find({ startedAt: { $gte: String(startedAt) } }, { sort: { startedAt: -1 }, ...(fields ? { fields } : {}) });

  /** Recent runs of the same test that started before the given one, newest first. */
  const before = (run, limit = 60) => runs.find({ scenario: run.scenario, startedAt: { $lt: String(run.startedAt) } }, { sort: { startedAt: -1 }, limit });

  const findByRunId = (runId) => runs.findOne({ runId: String(runId) });
  const findByJenkinsBuild = (buildId) => runs.findOne({ jenkinsBuildId: Number(buildId) });
  const clear = () => runs.remove({});

  /** Drop every reference to a deleted media URL from the stored runs. */
  async function detachMedia(urls) {
    const removed = new Set(urls);
    if (!removed.size) return 0;
    const affected = new Map();
    for (const url of removed) {
      const matches = [
        ...(await runs.find({ 'artifacts.screenshots': url })),
        ...(await runs.find({ 'artifacts.videos': url })),
      ];
      for (const run of matches) affected.set(run.runId, run);
    }
    for (const run of affected.values()) {
      await runs.upsert({ runId: run.runId }, {
        ...run,
        artifacts: {
          screenshots: (run.artifacts?.screenshots || []).filter((url) => !removed.has(url)),
          videos: (run.artifacts?.videos || []).filter((url) => !removed.has(url)),
        },
        steps: (run.steps || []).map((step) => (removed.has(step.screenshot) ? { ...step, screenshot: null } : step)),
      });
    }
    return affected.size;
  }

  return { list, since, before, add, findByRunId, findByJenkinsBuild, clear, detachMedia };
}

export default createRunHistoryStore;
