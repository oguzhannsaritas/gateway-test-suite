const SENSITIVE_TARGET = /(?:^|[^a-z\d])(?:password|passwd|pwd|sifre|parola|token|secret|otp|pin|cvv|cvc)(?:[^a-z\d]|$)/u;

function searchable(value) {
  return String(value ?? '')
    .toLocaleLowerCase('tr-TR')
    .replace(/[ğ]/gu, 'g')
    .replace(/[ü]/gu, 'u')
    .replace(/[ş]/gu, 's')
    .replace(/[ı]/gu, 'i')
    .replace(/[ö]/gu, 'o')
    .replace(/[ç]/gu, 'c');
}

/** Keep replay values intact while preventing password-like fields from being
 * rendered as plain text in editable step controls. */
export function isSensitiveFillStep(step = {}) {
  return step.testButton === 'Fill Button'
    && SENSITIVE_TARGET.test(searchable(step.selectedStep));
}

export default isSensitiveFillStep;
