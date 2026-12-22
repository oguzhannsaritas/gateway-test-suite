export const REDACTED_VALUE = '[REDACTED]';

export const SENSITIVE_FIELD_PATTERN_SOURCE = [
  'pass(?:word|wd|code)?',
  'pwd',
  'sifre',
  'parola',
  'token',
  'secret',
  'api\\s*key',
  'api\\s*anahtari',
  'auth(?:orization|entication)?',
  'credential',
  'session\\s*(?:id|key|token)',
  'private\\s*key',
  'client\\s*secret',
  'one\\s*time\\s*(?:code|password)',
  'tek\\s*kullanimlik\\s*kod',
  'otp',
  'pin',
  'cc\\s*(?:number|csc)',
  'card\\s*(?:number|security\\s*code)',
  'kart\\s*numarasi',
  'guvenlik\\s*kodu',
  'cvv',
  'cvc',
  'jwt',
  'cookie',
  'sid',
].join('|');

const SENSITIVE_FIELD_PATTERN = new RegExp(`(?:^|\\s)(?:${SENSITIVE_FIELD_PATTERN_SOURCE})(?:\\s|$)`, 'iu');
const AUTHORIZATION_VALUE = /\b(Bearer|Basic)\s+[^\s,;]+/giu;
// Other Authorization schemes (Token, Digest, ApiKey…) and cookies: the whole
// header value is a credential.
const OTHER_AUTHORIZATION_HEADER = /\b((?:proxy-)?authorization\s*:)(?!\s*(?:Bearer|Basic)\s)\s*[^\s|](?:[^\r\n|]*[^\s|])?/giu;
const COOKIE_HEADER = /\b((?:set-)?cookie\s*:)\s*[^\s|](?:[^\r\n|]*[^\s|])?/giu;
// key=value / key: value / "key":"value". The key is judged with the same
// word-based rule as JSON field names, so access_token, client_secret,
// accessToken, x-api-key and Şifre are all caught, while pinned or shipping are not.
const ASSIGNMENT = /(?<![\p{L}\p{N}_.-])([\p{L}\p{N}_.-]+)(["']?\s*[:=]\s*["']?)([^"',\s|}\]]+)/gu;
const redactAssignment = (match, key, separator, value) => (
  // "Authorization: Bearer [REDACTED]" was already handled by the scheme rule.
  isSensitiveFieldName(key) && !/^(?:Bearer|Basic|\[REDACTED)/iu.test(value) ? `${key}${separator}${REDACTED_VALUE}` : match
);

function identifierText(value) {
  // Keep the letter case so "ŞİFRE" stays one word for the camelCase split below.
  return String(value ?? '')
    .replace(/ğ/gu, 'g').replace(/Ğ/gu, 'G')
    .replace(/ü/gu, 'u').replace(/Ü/gu, 'U')
    .replace(/ş/gu, 's').replace(/Ş/gu, 'S')
    .replace(/ı/gu, 'i').replace(/İ/gu, 'I')
    .replace(/ö/gu, 'o').replace(/Ö/gu, 'O')
    .replace(/ç/gu, 'c').replace(/Ç/gu, 'C')
    .replace(/([a-z\d])([A-Z])/gu, '$1 $2')
    .replace(/[^A-Za-z\d]+/gu, ' ')
    .trim();
}

export function isSensitiveFieldName(value) {
  const text = identifierText(value);
  if (!text) return false;
  return SENSITIVE_FIELD_PATTERN.test(text);
}

export function isSensitiveRecorderField(input = {}) {
  return [
    input.type,
    input.autocomplete,
    input.name,
    input.id,
    input.ariaLabel,
    input.placeholder,
    input.label,
    input.accessibleName,
    input.selector,
  ].some(isSensitiveFieldName);
}

export function redactRecordedUrl(input) {
  const original = String(input || '');
  try {
    const url = new URL(original);
    let changed = false;
    if (url.username || url.password) changed = true;
    url.username = '';
    url.password = '';
    for (const key of [...url.searchParams.keys()]) {
      if (isSensitiveFieldName(key)) {
        changed = true;
        url.searchParams.set(key, REDACTED_VALUE);
      }
    }
    if (isSensitiveFieldName(url.hash)) {
      changed = true;
      url.hash = '';
    }
    return changed ? url.toString() : original;
  } catch {
    return original;
  }
}

function recorderFieldDescriptor(input) {
  const candidates = Array.isArray(input?.locatorCandidates)
    ? input.locatorCandidates.map((candidate) => candidate?.selector)
    : [];
  return {
    ...(input?.field && typeof input.field === 'object' ? input.field : {}),
    type: input?.inputType ?? input?.field?.type,
    autocomplete: input?.autocomplete ?? input?.field?.autocomplete,
    name: input?.name ?? input?.field?.name,
    id: input?.elementId ?? input?.field?.id,
    ariaLabel: input?.ariaLabel ?? input?.field?.ariaLabel,
    placeholder: input?.placeholder ?? input?.field?.placeholder,
    label: input?.label ?? input?.field?.label,
    accessibleName: input?.accessibleName ?? input?.field?.accessibleName,
    selector: [input?.selector, input?.selectedStep, ...candidates].filter(Boolean).join(' '),
  };
}

/**
 * Apply a server-side safety boundary to a raw or normalized recorder action.
 * This is deliberately independent from the browser instrumentation: even a
 * stale or compromised recorder client cannot persist a recognized secret.
 */
export function redactRecordedAction(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return input;
  const action = { ...input };
  const actionName = String(action.type || action.testButton || '').toLowerCase();
  const isFill = actionName === 'fill' || actionName.includes('fill');
  const sensitive = action.sensitive === true || isSensitiveRecorderField(recorderFieldDescriptor(action));

  if (isFill && sensitive) {
    if (Object.hasOwn(action, 'value')) action.value = REDACTED_VALUE;
    if (Object.hasOwn(action, 'inputValue')) action.inputValue = REDACTED_VALUE;
  }
  if (action.url) action.url = redactRecordedUrl(action.url);
  if (actionName.includes('goto') && action.selectedStep) {
    action.selectedStep = redactRecordedUrl(action.selectedStep);
  }

  // Field metadata is only required to make the redaction decision. Do not
  // retain it alongside the scenario or live snapshot.
  delete action.field;
  delete action.sensitive;
  delete action.inputType;
  delete action.autocomplete;
  delete action.name;
  delete action.elementId;
  delete action.ariaLabel;
  delete action.placeholder;
  delete action.label;
  delete action.accessibleName;
  return action;
}

export function redactRecordedScenario(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return input;
  return {
    ...input,
    ...(input.baseUrl ? { baseUrl: redactRecordedUrl(input.baseUrl) } : {}),
    ...(Array.isArray(input.steps)
      ? { steps: input.steps.map((step) => redactRecordedAction(step)) }
      : {}),
    ...(Array.isArray(input.flow)
      ? {
        flow: input.flow.map((item) => item?.kind === 'e2e'
          ? { ...item, step: redactRecordedAction(item.step) }
          : item),
      }
      : {}),
  };
}

function redactUrlEncodedString(input) {
  const text = String(input);
  if (!text.includes('=') || /[\r\n]/u.test(text)) return null;
  const parts = text.split('&');
  if (!parts.length || parts.some((part) => !part.includes('='))) return null;

  let changed = false;
  const redacted = parts.map((part) => {
    const separator = part.indexOf('=');
    const rawKey = part.slice(0, separator);
    let decodedKey = rawKey;
    try { decodedKey = decodeURIComponent(rawKey.replace(/\+/gu, ' ')); } catch { /* retain raw key */ }
    if (!isSensitiveFieldName(decodedKey)) return part;
    changed = true;
    return `${rawKey}=${encodeURIComponent(REDACTED_VALUE)}`;
  });
  return changed ? redacted.join('&') : text;
}

function redactString(input, seen, depth, maxDepth) {
  const text = String(input);
  const trimmed = text.trim();
  if (trimmed && ['{', '['].includes(trimmed[0])) {
    try {
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed === 'object') {
        return JSON.stringify(redactDeep(parsed, seen, depth + 1, maxDepth));
      }
    } catch { /* it is not a JSON body */ }
  }

  const form = redactUrlEncodedString(text);
  if (form !== null) return form.replace(AUTHORIZATION_VALUE, '$1 [REDACTED]');
  return redactCredentialText(text);
}

function redactDeep(value, seen, depth, maxDepth) {
  if (typeof value === 'string') return redactString(value, seen, depth, maxDepth);
  if (!value || typeof value !== 'object') return value;
  if (depth > maxDepth) return REDACTED_VALUE;
  if (seen.has(value)) return '[Circular]';
  seen.add(value);

  if (Array.isArray(value)) {
    const result = value.map((item) => redactDeep(item, seen, depth + 1, maxDepth));
    seen.delete(value);
    return result;
  }

  const result = {};
  for (const [key, item] of Object.entries(value)) {
    result[key] = isSensitiveFieldName(key)
      ? REDACTED_VALUE
      : redactDeep(item, seen, depth + 1, maxDepth);
  }
  seen.delete(value);
  return result;
}

/**
 * Redact secrets from JSON-compatible API payloads without mutating the input.
 * Objects/arrays stay structured; JSON and form-urlencoded strings stay
 * strings so callers can use this directly at the network-capture boundary.
 */
export function redactSensitiveData(value, { maxDepth = 32 } = {}) {
  const depthLimit = Number.isFinite(Number(maxDepth))
    ? Math.max(1, Math.min(100, Math.round(Number(maxDepth))))
    : 32;
  return redactDeep(value, new WeakSet(), 0, depthLimit);
}

/**
 * Remove credentials from human-readable execution/Jenkins log lines. A fill
 * step may still use its real value at runtime, but its result and console
 * representation must never repeat that value.
 */
/** Credentials written as headers or key/value pairs inside free text. */
function redactCredentialText(text) {
  return String(text)
    .replace(AUTHORIZATION_VALUE, '$1 [REDACTED]')
    .replace(OTHER_AUTHORIZATION_HEADER, `$1 ${REDACTED_VALUE}`)
    .replace(COOKIE_HEADER, `$1 ${REDACTED_VALUE}`)
    .replace(ASSIGNMENT, redactAssignment);
}

export function redactSensitiveLogMessage(input) {
  const original = String(input ?? '');
  const authSafe = redactCredentialText(original);
  const parts = authSafe.split(' | ');
  const isFillLog = parts.some((part) => /(?:Fill Button|Alanı doldur|Alani doldur|\bfill\b)/iu.test(part));
  if (!isFillLog) return authSafe;

  const sensitiveTargetIndex = parts.findIndex((part) => isSensitiveFieldName(part));
  if (sensitiveTargetIndex < 0) return authSafe;

  for (let index = sensitiveTargetIndex + 1; index < parts.length; index += 1) {
    if (/^\s*(?:Hata|Error)\s*:/iu.test(parts[index])) break;
    const label = parts[index].match(/^(\s*(?:Değer|Deger|Value)\s*:\s*)/iu)?.[1] || '';
    parts[index] = `${label}${REDACTED_VALUE}`;
  }
  return parts.join(' | ');
}

export function redactSensitiveLogText(input) {
  return String(input ?? '')
    .split(/\r?\n/u)
    .map(redactSensitiveLogMessage)
    .join('\n');
}
