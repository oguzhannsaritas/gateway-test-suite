import { randomUUID } from 'node:crypto';
import { normalizeStep } from '../utils/normalize.js';
import { ValidationError, validateScenario, validateScenarioName } from '../utils/validation.js';

const AUTHORING_MODES = new Set(['manual', 'recorder']);

function notFound(name) {
  const error = new Error(`Scenario not found: ${name}`);
  error.statusCode = 404;
  return error;
}

function normalizeRecorderAction(action) {
  return normalizeStep(action, {
    ensureId: true,
    idFactory: () => (Number.isFinite(Number(action?.sequence))
      ? `recorded-${Number(action.sequence)}`
      : randomUUID()),
  });
}

/**
 * Scenario catalogue of one workspace. The collection arrives already scoped,
 * so nothing here can address another tenant's documents.
 */
export function createScenarioStore({ scenarios }) {
  async function get(input) {
    const name = validateScenarioName(input);
    const scenario = await scenarios.findOne({ name });
    if (!scenario) throw notFound(name);
    return scenario;
  }

  async function save(input, { author } = {}) {
    const { automation, schedule, notify, ...definition } = input || {};
    const now = new Date().toISOString();
    const scenario = validateScenario({
      ...definition,
      steps: Array.isArray(input?.steps)
        ? input.steps.map((step) => normalizeStep(step, { ensureId: true, idFactory: randomUUID }))
        : input?.steps,
      createdBy: AUTHORING_MODES.has(input?.createdBy) ? input.createdBy : 'manual',
      createdAt: now,
      updatedAt: now,
      ...(author ? { author, updatedByUser: author } : {}),
    });
    return scenarios.upsertKeeping({ name: scenario.name }, scenario, ['createdAt', 'author', 'schedule', 'automation', 'notify']);
  }

  const list = () => scenarios.find({}, { sort: { name: 1 } });

  async function remove(input) {
    const name = validateScenarioName(input);
    return { name, deleted: (await scenarios.remove({ name })) > 0 };
  }

  async function setAutomation(input, automation) {
    const scenario = await get(input);
    // Patch only this field: a full rewrite would undo a schedule or a test
    // edit saved at the same moment.
    await scenarios.patch({ name: scenario.name }, { automation });
    return { ...scenario, automation };
  }

  async function setNotify(input, notify) {
    const scenario = await get(input);
    await scenarios.patch({ name: scenario.name }, { notify });
    return { ...scenario, notify };
  }

  async function setSchedule(input, schedule) {
    const scenario = await get(input);
    if (scenario.type !== 'backend') throw new ValidationError('Zamanlama yalnızca backend testleri için kullanılabilir.');
    await scenarios.patch({ name: scenario.name }, { schedule });
    return { ...scenario, schedule };
  }

  return { save, get, list, remove, setAutomation, setSchedule, setNotify };
}

/** Live recorder buffer of one user: the steps captured by the open recorder browser. */
export function createLiveRecordingStore({ liveRecordings }) {
  // Writes are read-modify-write on one document: run them one at a time so
  // parallel deletes ("clear all") and recorder updates do not undo each other.
  let tail = Promise.resolve();
  const serial = (task) => {
    const run = tail.then(task, task);
    tail = run.catch(() => {});
    return run;
  };

  async function readLive({ normalized = true } = {}) {
    const row = await liveRecordings.findOne({});
    const actions = Array.isArray(row?.steps) ? row.steps : [];
    return normalized ? actions.map(normalizeRecorderAction) : actions;
  }

  async function store(actions) {
    await liveRecordings.upsert({}, { steps: actions, updatedAt: new Date().toISOString() });
    return actions;
  }

  function writeLive(actions) {
    if (!Array.isArray(actions)) return Promise.reject(new ValidationError('Live steps must be an array'));
    return serial(() => store(actions));
  }

  const removeLive = (target) => serial(() => removeOne(target));

  async function removeOne({ index, id } = {}) {
    const raw = await readLive({ normalized: false });
    let target = Number.isInteger(index) ? index : -1;
    if (target < 0 && id !== undefined) {
      target = raw.findIndex((step) => String(step.id ?? `recorded-${step.sequence}`) === String(id));
    }
    if (target < 0 || target >= raw.length) {
      throw new ValidationError('A valid live step index or id is required');
    }
    raw.splice(target, 1);
    await store(raw);
    return readLive();
  }

  return { readLive, writeLive, removeLive };
}

export default createScenarioStore;
