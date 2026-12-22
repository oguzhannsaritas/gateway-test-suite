/** Single source of truth for which inputs each step action takes. */
const WITHOUT_TARGET = new Set(["Wait For Timeout", "Wait For Load State", "Press Key"]);
const WITH_VALUE = new Set(["Fill Button", "Wait For Timeout", "Wait For Load State", "Assert Text", "Press Key"]);

export const actionNeedsTarget = (action) => !WITHOUT_TARGET.has(action);
export const actionNeedsValue = (action) => WITH_VALUE.has(action);
export const PRESSABLE_KEYS = ["Enter", "Tab", "Escape", "Space", "Backspace", "ArrowDown", "ArrowUp"];
