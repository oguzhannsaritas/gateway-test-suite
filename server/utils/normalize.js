/**
 * Canonical action labels shared by the API, compiler and runtime.
 * Keeping these strings in one place is important because saved scenarios are
 * intentionally portable JSON documents.
 */
export const ACTION_TYPES = Object.freeze({
  GOTO: 'Goto URL',
  CLICK: 'Click Button',
  FILL: 'Fill Button',
  CHECK: 'Check',
  UNCHECK: 'Uncheck',
  SELECT_OPTION: 'Select Option',
  TEXT: 'Text Button',
  WAIT_TIMEOUT: 'Wait For Timeout',
  WAIT_LOAD: 'Wait For Load State',
  SCROLL: 'Scroll',
  PRESS: 'Press Key',
  ASSERT_VISIBLE: 'Assert Visible',
  ASSERT_TEXT: 'Assert Text',
});

const CANONICAL = new Map(
  Object.values(ACTION_TYPES).map((value) => [value.toLocaleLowerCase('en-US'), value]),
);

/**
 * Convert recorder and UI action names to the canonical panel labels.
 * Unknown values deliberately fall back to Click Button so a malformed step
 * still has a deterministic meaning.
 */
export function normalizeTestButton(input) {
  const original = String(input ?? '').trim();
  const value = original.toLocaleLowerCase('en-US');

  if (CANONICAL.has(value)) return CANONICAL.get(value);

  // Assertions have to be checked before the generic text/click rules.
  if (/assert\s*text|expect\s*text|metin\s*(doğrula|dogrula)/u.test(value)) {
    return ACTION_TYPES.ASSERT_TEXT;
  }
  if (/assert\s*(visible|visibility)|expect\s*(visible|visibility)|görünür|gorunur/u.test(value)) {
    return ACTION_TYPES.ASSERT_VISIBLE;
  }
  if (/\bgoto\b|go\s*to|navigate|navigation|url|sayfaya\s*git|adrese\s*git/u.test(value)) {
    return ACTION_TYPES.GOTO;
  }
  if (/\buncheck\b|toggle\s*off|işareti\s*kaldır|isareti\s*kaldir/u.test(value)) {
    return ACTION_TYPES.UNCHECK;
  }
  if (/\bcheck\b|toggle\s*on|checkbox|radio|işaretle|isaretle/u.test(value)) {
    return ACTION_TYPES.CHECK;
  }
  if (/\bselect\b|select\s*option|selectoption|dropdown|combobox|seçenek\s*seç|secenek\s*sec/u.test(value)) {
    return ACTION_TYPES.SELECT_OPTION;
  }
  if (/^press$|press\s*key|keyboard|tuşa\s*bas|tusa\s*bas/u.test(value)) return ACTION_TYPES.PRESS;
  if (/\bfill\b|password|type\b|input|enter\s+(text|value)|doldur|yaz/u.test(value)) {
    return ACTION_TYPES.FILL;
  }
  if (/wait.*timeout|timeout.*wait|bekle.*(ms|saniye|milisaniye)|sleep/u.test(value)) {
    return ACTION_TYPES.WAIT_TIMEOUT;
  }
  if (/wait.*load|load.*state|networkidle|domcontentloaded|yüklen|yuklen/u.test(value)) {
    return ACTION_TYPES.WAIT_LOAD;
  }
  if (/scroll|kaydır|kaydir/u.test(value)) return ACTION_TYPES.SCROLL;
  if (/\btext\b|normalize-space|text\s*\(\)|metin/u.test(value)) return ACTION_TYPES.TEXT;
  if (/\bclick\b|login|press|tap|tıkla|tikla/u.test(value)) return ACTION_TYPES.CLICK;

  return ACTION_TYPES.CLICK;
}

/** Index of the first "=>" outside quotes and brackets, or -1. */
function topLevelArrow(selector) {
  let quote = null;
  let depth = 0;
  for (let index = 0; index < selector.length - 1; index += 1) {
    const char = selector[index];
    if (quote) {
      if (char === '\\') index += 1;
      else if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'") quote = char;
    else if (char === '[' || char === '(') depth += 1;
    else if ((char === ']' || char === ')') && depth > 0) depth -= 1;
    else if (depth === 0 && char === '=' && selector[index + 1] === '>') return index;
  }
  return -1;
}

function stringValue(value) {
  if (value === undefined || value === null) return '';
  return String(value);
}

/** Normalize either a Panel Step or a raw recorder action. */
export function normalizeStep(step, { ensureId = false, idFactory } = {}) {
  const source = typeof step === 'string' ? { testButton: step } : (step ?? {});
  const rawButton = source.testButton ?? source.action ?? source.type ?? '';
  let testButton = normalizeTestButton(rawButton);
  let selectedStep = stringValue(
    source.selectedStep ?? source.selector ?? source.url ?? source.target ?? '',
  ).trim();
  let value = stringValue(source.value ?? source.inputValue ?? source.expectedText ?? '');
  const optionValues = Array.isArray(source.optionValues ?? source.values)
    ? (source.optionValues ?? source.values)
      .slice(0, 100)
      .map((option) => stringValue(option).slice(0, 1_000))
    : [];

  // Some providers return "selector => visible text". The right-hand side is
  // the user-facing target consumed by getByText. An arrow inside quotes or
  // brackets belongs to the selector (role=button[name="Devam => Öde"]), and
  // recorder steps carry their own locator candidates, so those stay as-is.
  const arrow = Array.isArray(source.locatorCandidates) && source.locatorCandidates.length ? -1 : topLevelArrow(selectedStep);
  if (arrow >= 0) {
    const visibleText = selectedStep.slice(arrow + 2).trim();
    selectedStep = visibleText || selectedStep.slice(0, arrow).trim();
    testButton = ACTION_TYPES.TEXT;
  }

  if ([ACTION_TYPES.CHECK, ACTION_TYPES.UNCHECK].includes(testButton)) value = '';

  const normalized = { testButton, selectedStep, value };

  if (testButton === ACTION_TYPES.SELECT_OPTION) {
    if (optionValues.length) normalized.optionValues = optionValues;
    if (typeof source.multiple === 'boolean') normalized.multiple = source.multiple;
  }

  if (Array.isArray(source.locatorCandidates)) {
    normalized.locatorCandidates = source.locatorCandidates.slice(0, 8).flatMap((candidate) => {
      if (!candidate || typeof candidate !== 'object') return [];
      const selector = stringValue(candidate.selector).trim();
      if (!selector || selector.length > 2_000) return [];
      const next = { selector };
      const hasText = stringValue(candidate.hasText).trim();
      const strategy = stringValue(candidate.strategy).trim();
      const role = stringValue(candidate.role).trim().toLowerCase();
      const name = stringValue(candidate.name).trim();
      if (hasText) next.hasText = hasText.slice(0, 500);
      if (strategy) next.strategy = strategy.slice(0, 50);
      if (/^[a-z][a-z0-9-]{0,49}$/u.test(role)) next.role = role;
      if (name) next.name = name.slice(0, 500);
      if (typeof candidate.exact === 'boolean') next.exact = candidate.exact;
      return [next];
    });
  }

  if (testButton === ACTION_TYPES.GOTO && ['navigate', 'wait'].includes(source.navigationMode)) {
    normalized.navigationMode = source.navigationMode;
  }

  if (source.id !== undefined && source.id !== null && String(source.id).trim()) {
    normalized.id = String(source.id);
  } else if (ensureId) {
    normalized.id = idFactory ? idFactory() : globalThis.crypto.randomUUID();
  }

  // Recorder timing is useful in the live UI but is not required at runtime.
  if (Number.isFinite(Number(source.sequence))) normalized.sequence = Number(source.sequence);
  if (Number.isFinite(Number(source.timestamp))) normalized.timestamp = Number(source.timestamp);

  return normalized;
}

export function normalizeSteps(steps, options) {
  if (!Array.isArray(steps)) return [];
  return steps.map((step) => normalizeStep(step, options));
}

export default normalizeStep;
