export function cn(...values) {
  return values
    .flat(Infinity)
    .filter(Boolean)
    .join(" ");
}

export function createId(prefix = "step") {
  const value = globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2);
  return `${prefix}-${value}`;
}

/** Browsers offer the clipboard only over HTTPS and on localhost; a panel opened over plain HTTP needs the older way. */
export async function copyText(text) {
  if (navigator.clipboard) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const focused = document.activeElement;
  const field = document.createElement("textarea");
  field.value = text;
  field.style.cssText = "position: fixed; opacity: 0";
  document.body.append(field);
  field.select();
  const copied = document.execCommand("copy");
  field.remove();
  focused?.focus?.();
  if (!copied) throw new Error("copy failed");
}

export function getErrorMessage(error, fallback = "Beklenmeyen bir hata oluştu.") {
  const data = error?.response?.data;
  const candidates = [data?.error, data?.message, typeof data === "string" ? data : null, error?.message];
  const message = candidates.find((value) => typeof value === "string" && value.trim());
  return message?.trim() || fallback;
}

export function formatDuration(value) {
  const duration = Number(value) || 0;
  if (duration < 1000) return `${duration} ms`;
  return `${(duration / 1000).toFixed(duration < 10_000 ? 1 : 0)} sn`;
}

export function formatDate(value, options = {}, language = "tr") {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat(language === "en" ? "en-GB" : "tr-TR", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    ...options,
  }).format(date);
}

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export const ACTION_LABELS = {
  "Goto URL": "URL'ye git",
  "Click Button": "Tıkla",
  "Fill Button": "Alanı doldur",
  Check: "İşaretle",
  Uncheck: "İşareti kaldır",
  "Select Option": "Seçenek seç",
  "Text Button": "Metni bul",
  "Wait For Timeout": "Süre bekle",
  "Wait For Load State": "Yüklenmeyi bekle",
  Scroll: "Kaydır",
  "Press Key": "Tuşa bas",
  "Assert Visible": "Görünür mü?",
  "Assert Text": "Metni doğrula",
  "System Check": "Sistem kontrolü",
  "Health Check": "Sistem kontrolü",
  "Speed Measurement": "Hız ölçümü",
  "Speed Run": "Hız ölçümü",
  "Stress Load": "Yük testi",
  "Stress Run": "Yük testi",
  "API Payload Observation": "API payload'ını gözlemle",
  "API Response Observation": "API yanıtını gözlemle",
};

/** Log lines carry a leading status emoji for the Jenkins console; the UI shows its own level marker. */
export function cleanLogMessage(message) {
  return String(message ?? "").replace(/^[\p{Extended_Pictographic}\uFE0F\s]+/u, "");
}

export function humanizeAction(action) {
  return ACTION_LABELS[action] || action || "Adım";
}

/**
 * Upper bound for a "until" filter picked with minute precision: the whole
 * chosen minute counts, so 14:30 also keeps a run that started at 14:30:20.
 */
export function endOfMinute(value) {
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? time + 59_999 : null;
}
