/** A manually changed target must not keep the recorder's original locators. */
export function applyStepPatch(step, patch) {
  const next = { ...step, ...patch };
  if (Object.hasOwn(patch, 'selectedStep') && patch.selectedStep !== step.selectedStep) {
    delete next.locatorCandidates;
    delete next.navigationMode;
  }
  return next;
}

/** Merge recorder refreshes without discarding the user's local edits. */
export function mergeRecordedStep(previous, incoming, edits = {}) {
  return applyStepPatch({ ...previous, ...incoming }, edits);
}
