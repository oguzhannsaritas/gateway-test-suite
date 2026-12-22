import { humanizeAction } from "./utils.js";

function stepKey(step) {
  const value = step?.stepId || step?.id;
  return value === undefined || value === null ? "" : String(value);
}

export function artifactValue(value) {
  if (!value) return "";
  return String(typeof value === "string" ? value : value.url || value.path || value.screenshot || "");
}

/** Render captured API bodies without losing plain-text responses. */
export function formatObservationData(value) {
  if (value === undefined) return "Bu kayıtta veri gövdesi yok.";
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return "Boş veri gövdesi";
    try {
      return JSON.stringify(JSON.parse(trimmed), null, 2);
    } catch {
      return value;
    }
  }
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function artifactFileName(value) {
  if (value?.name) return String(value.name);
  const raw = artifactValue(value);
  return raw.split(/[?#]/u)[0].split("/").filter(Boolean).at(-1) || "kanıt";
}

function artifactStepNumber(value) {
  const explicit = Number(value?.stepIndex ?? value?.stepNumber);
  if (Number.isFinite(explicit) && explicit > 0) return explicit;
  const raw = `${value?.stepLabel || ""} ${artifactValue(value)}`;
  const match = raw.match(/(?:adım|step)[-_\s]*(\d+)/iu);
  return match ? Number(match[1]) : Number.POSITIVE_INFINITY;
}

/**
 * Reconcile backend results with the exact plan snapshot that was submitted.
 * The plan order wins so edited/reordered saved tests keep their visual order,
 * while backend status, timing, error, and evidence remain authoritative.
 */
export function mergeRunSteps(plannedSteps = [], executedSteps = [], runStatus = "", runError = "") {
  const plan = Array.isArray(plannedSteps) ? plannedSteps : [];
  const executed = Array.isArray(executedSteps) ? executedSteps : [];
  const resultById = new Map();
  executed.forEach((step, index) => {
    const key = stepKey(step);
    if (key && !resultById.has(key)) resultById.set(key, { step, index });
  });

  const used = new Set();
  const merged = plan.flatMap((planned, index) => {
    const key = stepKey(planned);
    if (planned?.planKind === "speed" && key) {
      const speedMatches = executed
        .map((step, executedIndex) => ({ step, index: executedIndex }))
        .filter(({ step, index: executedIndex }) => !used.has(executedIndex) && stepKey(step).startsWith(`${key}-run-`));
      if (speedMatches.length) {
        speedMatches.forEach(({ index: executedIndex }) => used.add(executedIndex));
        return speedMatches.map(({ step: actual }, sampleIndex) => ({
          ...planned,
          ...actual,
          id: actual?.stepId || actual?.id || `${key}-run-${sampleIndex + 1}`,
          stepId: actual?.stepId || actual?.id || `${key}-run-${sampleIndex + 1}`,
          status: actual?.status || "pending",
        }));
      }
    }
    let match = key ? resultById.get(key) : null;
    if (match && used.has(match.index)) match = null;
    const positionalKey = stepKey(executed[index]);
    const canUsePosition = !key || !positionalKey || /^step-\d+$/u.test(positionalKey);
    if (!match && canUsePosition && executed[index] && !used.has(index)) match = { step: executed[index], index };
    if (match) used.add(match.index);

    const actual = match?.step;
    const fallbackStatus = runStatus === "passed"
      ? "passed"
      : runStatus === "failed" && !executed.length && index === 0
        ? "failed"
        : "pending";
    const id = planned?.id || actual?.id || actual?.stepId || `step-${index + 1}`;
    return [{
      ...planned,
      ...(actual || {}),
      id,
      stepId: actual?.stepId || actual?.id || planned?.stepId || planned?.id || id,
      status: actual?.status || fallbackStatus,
      ...(runStatus === "failed" && !executed.length && index === 0 && runError
        ? { error: runError }
        : {}),
    }];
  });

  executed.forEach((step, index) => {
    if (used.has(index)) return;
    const id = step?.id || step?.stepId || `result-step-${index + 1}`;
    merged.push({ ...step, id, stepId: step?.stepId || step?.id || id });
  });

  return merged;
}

/** Step screenshots are always first and follow the reconciled execution plan. */
export function buildEvidenceItems(steps = [], artifactScreenshots = [], videos = []) {
  const seen = new Set();
  const items = [];
  const add = (entry) => {
    const raw = artifactValue(entry.item);
    const key = `${entry.kind}:${raw}`;
    if (!raw || seen.has(key)) return false;
    seen.add(key);
    items.push({ ...entry, fileName: artifactFileName(entry.item) });
    return true;
  };

  (Array.isArray(steps) ? steps : []).forEach((step, index) => {
    if (!step?.screenshot) return;
    const action = humanizeAction(step.testButton);
    add({
      item: step.screenshot,
      kind: "image",
      source: "step",
      sequence: index + 1,
      sequenceLabel: String(index + 1).padStart(2, "0"),
      stepId: stepKey(step),
      status: step.status || "pending",
      action,
      detail: step.selectedStep || step.value || "—",
      durationMs: Number(step.durationMs) || 0,
      title: `Adım ${index + 1} · ${action}`,
    });
  });

  const extras = (Array.isArray(artifactScreenshots) ? artifactScreenshots : [])
    .map((item, index) => ({ item, index, order: artifactStepNumber(item) }))
    .sort((a, b) => a.order - b.order || a.index - b.index);
  let extraSequence = 0;
  extras.forEach(({ item }) => {
    const raw = artifactValue(item);
    if (!raw || seen.has(`image:${raw}`)) return;
    extraSequence += 1;
    add({
      item,
      kind: "image",
      source: "artifact",
      sequenceLabel: `E${String(extraSequence).padStart(2, "0")}`,
      status: "evidence",
      action: "Ek ekran görüntüsü",
      detail: "Koşu kanıtı",
      durationMs: 0,
      title: `Ek ekran görüntüsü ${extraSequence}`,
    });
  });

  let videoSequence = 0;
  (Array.isArray(videos) ? videos : []).forEach((item) => {
    const raw = artifactValue(item);
    if (!raw || seen.has(`video:${raw}`)) return;
    videoSequence += 1;
    add({
      item,
      kind: "video",
      source: "video",
      sequenceLabel: `V${String(videoSequence).padStart(2, "0")}`,
      status: "evidence",
      action: "Koşu videosu",
      detail: "Test oturumu kaydı",
      durationMs: 0,
      title: `Koşu videosu ${videoSequence}`,
    });
  });

  return items;
}

function normalizeLogs(logs) {
  if (Array.isArray(logs)) return logs;
  if (!logs) return [];
  return String(logs).split(/\r?\n/u).filter(Boolean).map((message) => ({
    level: /(?:error|failed|başarısız|❌)/iu.test(message)
      ? "error"
      : /(?:warning|uyarı|⚠|⏭)/iu.test(message) ? "warning"
      : /(?:success|passed|tamamlandı|✅|🏁)/iu.test(message)
        ? "success"
        : "info",
    message,
  }));
}

/** Preserve source order and attach each log to its saved-plan step when possible. */
export function buildLogRows(logs = [], steps = []) {
  const plan = Array.isArray(steps) ? steps : [];
  const stepIndexes = new Map(plan.map((step, index) => [stepKey(step), index]).filter(([key]) => key));
  return normalizeLogs(logs).map((log, index) => {
    const explicitIndex = stepIndexes.get(String(log?.stepId || ""));
    const messageNumber = String(log?.message || "").match(/(?:adım|step)\s*0*(\d+)/iu);
    const inferredIndex = messageNumber ? Number(messageNumber[1]) - 1 : undefined;
    const stepIndex = explicitIndex ?? (Number.isInteger(inferredIndex) && plan[inferredIndex] ? inferredIndex : undefined);
    const step = stepIndex === undefined ? null : plan[stepIndex];
    const level = ["success", "error", "info", "warning"].includes(log?.level) ? log.level : "info";
    return {
      ...log,
      id: log?.id || `${log?.timestamp || "log"}-${index}`,
      sequence: index + 1,
      level,
      message: String(log?.message || ""),
      stepIndex,
      stepNumber: stepIndex === undefined ? null : stepIndex + 1,
      stepLabel: step ? humanizeAction(step.testButton) : "Koşu",
    };
  });
}
