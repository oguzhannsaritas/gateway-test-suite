import { createId } from "./utils.js";

export function normalizeLiveStep(step) {
  const types = {
    goto: "Goto URL",
    click: "Click Button",
    fill: "Fill Button",
    check: "Check",
    uncheck: "Uncheck",
    selectOption: "Select Option",
  };
  return {
    id: step.id || `record-${step.sequence ?? createId()}`,
    testButton: types[step.type] || step.testButton || "Click Button",
    selectedStep: step.url || step.selector || step.selectedStep || "",
    value: step.value || "",
    status: "pending",
    editable: true,
    planKind: "e2e",
    sequence: step.sequence,
    locatorCandidates: step.locatorCandidates,
    optionValues: step.optionValues,
    multiple: step.multiple,
    navigationMode: step.navigationMode,
  };
}

/** Persist replay metadata as well as the visible fields. */
export function recordedE2EStep(step) {
  return {
    id: step.id, testButton: step.testButton, selectedStep: step.selectedStep, value: step.value || '',
    ...(step.locatorCandidates?.length ? { locatorCandidates: step.locatorCandidates } : {}),
    ...(step.optionValues?.length ? { optionValues: step.optionValues } : {}),
    ...(typeof step.multiple === 'boolean' ? { multiple: step.multiple } : {}),
    ...(step.navigationMode ? { navigationMode: step.navigationMode } : {}),
  };
}
