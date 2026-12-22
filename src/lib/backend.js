import { scriptLanguage } from "../../shared/script-languages.js";
import { nativeScript } from "./native-script.js";
import { curlRequest, nativeRequestToScript } from "./native-request.js";
import { createId } from "./utils.js";

export const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];


export const BODY_TYPES = [
  { value: "none", label: "Gövde yok" },
  { value: "json", label: "JSON" },
  { value: "form", label: "Form (urlencoded)" },
  { value: "text", label: "Düz metin" },
];

export const TARGETS = [
  { value: "status", label: "HTTP durumu" },
  { value: "json", label: "JSON alanı" },
  { value: "header", label: "Yanıt başlığı" },
  { value: "body", label: "Ham gövde" },
  { value: "time", label: "Yanıt süresi (ms)" },
];

export const UNARY = ["exists", "notExists", "isNull", "notNull", "empty", "notEmpty", "sortedDesc", "sortedAsc"];

const OPERATORS = [
  { value: "equals", label: "eşittir" },
  { value: "notEquals", label: "eşit değildir" },
  { value: "exists", label: "var" },
  { value: "notExists", label: "yok" },
  { value: "type", label: "tipi (string, number, array…)" },
  { value: "contains", label: "içerir" },
  { value: "notContains", label: "içermez" },
  { value: "matches", label: "regex ile eşleşir" },
  { value: "oneOf", label: "şunlardan biri (a,b,c)" },
  { value: "gt", label: "büyüktür" },
  { value: "gte", label: "büyük ya da eşit" },
  { value: "lt", label: "küçüktür" },
  { value: "lte", label: "küçük ya da eşit" },
  { value: "isNull", label: "null" },
  { value: "notNull", label: "null değil" },
  { value: "empty", label: "boş" },
  { value: "notEmpty", label: "boş değil" },
  { value: "lengthEquals", label: "uzunluk eşittir" },
  { value: "lengthGte", label: "uzunluk en az" },
  { value: "lengthLte", label: "uzunluk en fazla" },
  { value: "sortedDesc", label: "azalan sıralı" },
  { value: "sortedAsc", label: "artan sıralı" },
];
const BY_TARGET = {
  status: ["equals", "notEquals", "oneOf", "lt", "gte"],
  time: ["lt", "lte"],
  header: ["equals", "contains", "matches", "exists", "notExists"],
  body: ["contains", "notContains", "matches", "equals", "empty", "notEmpty"],
};
export const operatorsFor = (target) => (BY_TARGET[target] ? OPERATORS.filter((item) => BY_TARGET[target].includes(item.value)) : OPERATORS);

export const EXTRACT_SOURCES = [
  { value: "json", label: "JSON alanı" },
  { value: "header", label: "Yanıt başlığı" },
  { value: "status", label: "HTTP durumu" },
];

export const blankRow = () => ({ id: createId("row"), key: "", value: "", enabled: true });
export const blankAssertion = (overrides = {}) => ({ id: createId("assert"), target: "json", path: "", op: "exists", value: "", ...overrides });
export const blankExtract = () => ({ id: createId("var"), name: "", source: "json", path: "", secret: false });
export const blankRequest = (overrides = {}) => ({
  id: createId("req"),
  name: "",
  method: "GET",
  url: "{{base_url}}/",
  headers: [],
  query: [],
  bodyType: "none",
  body: "",
  timeoutMs: 30000,
  assertions: [blankAssertion({ target: "status", op: "equals", value: "200" })],
  extract: [],
  critical: false,
  retry: { attempts: 1, allowUnsafe: false, delayMs: 1000 },
  note: "",
  ...overrides,
});

export const MODES = [
  { value: "script", label: "Script" },
  { value: "requests", label: "İstek zinciri" },
];

export const STARTER_SCRIPT = `// Ortam değişkenleri: env.core_url, env.panel_email …  (Backend → Ortamlar)
// Araçlar: http, expect, test, log, retry, sleep, secret, crypto, files

const core = http.client({ baseUrl: env.core_url });

// Hazırlık: bir kez giriş yap, token'ı tüm isteklerde kullan.
const login = await core.post("/auth/token", {
  headers: { "X-Client-Type": "native" },
  json: { email: env.panel_email, password: env.panel_password },
});
expect(login).toHaveStatus(200);
const api = core.client({ headers: { Authorization: "Bearer " + secret(login.json.data.accessToken) } });

test("endpoint 200 döner ve zarf doğru", async () => {
  const res = await api.get("/applications", { query: { pageNumber: 1, pageSize: 10 } });
  expect(res).toHaveStatus(200);
  expect(res.json.isSuccess).toBe(true);
  expect(res.json.data).toBeType("array");
});

test("geçersiz parametre 422 döner", async () => {
  const res = await api.get("/applications", { query: { pageSize: 500 } });
  expect(res).toHaveStatus(422);
  expect(res.json.errors.code).toBe("VAL_000");
});
`;

/** Building blocks the editor can drop at the cursor. Patterns, not contracts. */
export const SNIPPETS = [
  { label: "Test", code: `test("ne doğrulanıyor", async () => {\n  const res = await api.get("/yol");\n  expect(res).toHaveStatus(200);\n});\n` },
  { label: "Giriş + istemci", code: `const core = http.client({ baseUrl: env.core_url });\nconst login = await core.post("/auth/token", {\n  headers: { "X-Client-Type": "native" },\n  json: { email: env.panel_email, password: env.panel_password },\n});\nexpect(login).toHaveStatus(200);\nconst api = core.client({ headers: { Authorization: "Bearer " + secret(login.json.data.accessToken) } });\n` },
  { label: "Secret key istemcisi", code: `const pub = http.client({ baseUrl: env.public_url, headers: { Authorization: "Bearer " + env.public_secret_key } });\n` },
  { label: "POST + gövde", code: `const res = await api.post("/yol", { json: { alan: "değer" } });\nexpect(res).toHaveStatus([200, 201]);\nexpect(res.json.data).toHaveProperty("id");\n` },
  { label: "Hata zarfı", code: `expect(res).toHaveStatus(422);\nexpect(res.json.isSuccess).toBe(false);\nexpect(res.json.errors.code).toBe("VAL_000");\nexpect(res.json.errors.fields).toHaveProperty("alanAdi");\n` },
  { label: "Her öğeyi doğrula", code: `for (const item of res.json.data) {\n  expect(item.status).toBeOneOf(["ACTIVATED", "DRAFT"]);\n  expect(item.count).toBeGreaterThanOrEqual(0);\n}\nexpect(res.json.data.map((item) => item.count)).toBeSorted("desc");\n` },
  { label: "Sayfalama", code: `const page = await api.get("/yol", { query: { pageNumber: 1, pageSize: 10 } });\nexpect(page.json.data.length).toBeLessThanOrEqual(10);\nexpect(page.json.pagingMetadata.pageSize).toBe(10);\n` },
  { label: "Sonucu bekle (retry)", code: `await retry(async () => {\n  const res = await api.get("/yol/" + id);\n  expect(res.json.data.status).toBe("delivered");\n}, { attempts: 10, delayMs: 2000 });\n` },
  { label: "İki ucu karşılaştır", code: `const [panel, pub] = await Promise.all([api.get("/panel/yol"), publicApi.get("/public/yol")]);\nexpect(pub.json.data.sentCount).toBe(panel.json.data.sentCount);\n` },
  { label: "Dosya yükleme", code: `const form = new FormData();\nform.append("file", files.png());\nconst res = await api.post("/yol", { body: form });\nexpect(res).toHaveStatus([200, 201]);\n` },
  { label: "İmzalı webhook", code: `const payload = JSON.stringify({ entry: [] });\nconst res = await http.post(env.edge_url + "/v1/wa/webhook", {\n  headers: { "Content-Type": "application/json", "X-Hub-Signature-256": "sha256=" + crypto.hmacSha256(env.meta_app_secret, payload) },\n  body: payload,\n});\nexpect(res).toHaveStatus(200);\n` },
  { label: "Tarih aralığı", code: `const day = (offset) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);\nconst range = { startDate: day(-7), endDate: day(1), timezone: "Europe/Istanbul" };\n` },
];

export const API_REFERENCE = [
  ["test(ad, async () => { … })", "Bir test tanımlar; her test sonuçta ayrı satırdır. test.skip ve test.only da var."],
  ["http.get / post / put / patch / delete(url, { query, headers, json, form, body, timeoutMs })", "İstek atar. Dönen değer: status, ok, headers, json, text, durationMs."],
  ["http.client({ baseUrl, headers })", "Taban adresi ve ortak başlıkları olan istemci. .client() ile türetilebilir."],
  ["expect(değer)", "toBe, toEqual, toBeType, toContain, toMatch, toHaveProperty, toHaveLength, toBeEmpty, toBeOneOf, toBeSorted, toBeGreaterThan(OrEqual), toBeLessThan(OrEqual), toBeNull, toBeDefined, toBeTruthy, toSatisfy ve .not"],
  ["expect(res).toHaveStatus(200) · toHaveHeader(ad, değer)", "Yanıta özel doğrulamalar. Durum için dizi de verilebilir: [200, 201]."],
  ["env.ad", "Seçili ortamın ve testin değişkenleri (salt okunur)."],
  ["secret(değer)", "Değeri kayıtlarda maskeler; token gibi çalışma anında üretilenler için."],
  ["crypto.hmacSha256(anahtar, veri) · sha256(veri) · uuid() · base64(veri)", "İmza ve özet üretir; ör. webhook için X-Hub-Signature-256."],
  ["files.png() · files.text(içerik, tür, ad) · files.fromBase64(b64, tür, ad)", "Yükleme uçları için örnek dosya. FormData’ya ekleyip body olarak gönder."],
  ["retry(fn, { attempts, delayMs }) · sleep(ms) · log(…)", "Sonradan oluşan sonucu bekleme, bekleme ve sonuca not düşme."],
];

/** A pasted cURL command as script code. */
export function curlToScript(parsed, { language = "javascript", script = "", variables = [] } = {}) {
  if (language !== "javascript") {
    const request = curlRequest(parsed);
    const base = variables.filter(({ value, secret, key }) => !secret && value && !/openapi/iu.test(key))
      .map(({ key, value }) => ({ key, url: value.replace(/\/+$/u, "") }))
      .filter(({ url }) => /^https?:\/\//iu.test(url) && (request.target === url || request.target.startsWith(`${url}/`)))
      .sort((a, b) => b.url.length - a.url.length)[0];
    if (base) {
      request.target = request.target.slice(base.url.length);
      request.baseKey = base.key;
    }
    return nativeRequestToScript(language, script, request);
  }
  const options = [];
  if (parsed.query.length) options.push(`query: ${JSON.stringify(Object.fromEntries(parsed.query.map((row) => [row.key, row.value])))}`);
  if (parsed.headers.length) options.push(`headers: ${JSON.stringify(Object.fromEntries(parsed.headers.map((row) => [row.key, row.value])))}`);
  if (parsed.bodyType === "json") {
    let json = parsed.body;
    try { json = JSON.stringify(JSON.parse(parsed.body)); } catch { json = JSON.stringify(parsed.body); }
    options.push(`json: ${json}`);
  } else if (parsed.bodyType !== "none") options.push(`body: ${JSON.stringify(parsed.body)}`);
  const args = options.length ? `, {\n    ${options.join(",\n    ")},\n  }` : "";
  return `test("${parsed.method} ${parsed.url.replace(/^https?:\/\/[^/]+/u, "")}", async () => {\n  const res = await http.${parsed.method.toLowerCase()}(${JSON.stringify(parsed.url)}${args});\n  expect(res).toHaveStatus(200);\n});\n`;
}

const withIds = (list, prefix) => (list || []).map((item) => ({ ...item, id: item.id || createId(prefix) }));

/** Stored suite → editor draft (rows get stable ids for React keys). */
export function toDraft(scenario) {
  const config = scenario?.backendConfig || {};
  const language = scriptLanguage(config.language)?.value || "javascript";
  return {
    language,
    name: scenario?.name || "",
    mode: config.mode || (scenario ? "requests" : "script"),
    script: config.script ?? (nativeScript[language]?.starter || STARTER_SCRIPT),
    scriptDrafts: {},
    timeoutSec: config.timeoutSec || 120,
    description: config.description || "",
    environment: config.environment || "",
    variables: withIds(config.variables, "row"),
    headers: withIds(config.headers, "row"),
    requests: (config.requests?.length ? config.requests : [blankRequest()]).map((request) => ({
      ...blankRequest(),
      ...request,
      headers: withIds(request.headers, "row"),
      query: withIds(request.query, "row"),
      assertions: withIds(request.assertions, "assert"),
      extract: withIds(request.extract, "var"),
      retry: { attempts: 1, allowUnsafe: false, delayMs: 1000, ...(request.retry || {}) },
    })),
  };
}

const stripRows = (list) => (list || []).filter((row) => row.key?.trim()).map(({ key, value, enabled }) => ({ key: key.trim(), value, enabled: enabled !== false }));

/** Editor draft → the payload the API validates. */
export function toPayload(draft) {
  if (draft.mode === "script") {
    return {
      name: draft.name.trim(),
      type: "backend",
      backendConfig: {
        mode: "script",
        description: draft.description,
        environment: draft.environment || null,
        variables: stripRows(draft.variables).map(({ key, value }) => ({ key, value })),
        script: draft.script,
        language: draft.language || "javascript",
        timeoutSec: draft.timeoutSec,
      },
    };
  }
  return {
    name: draft.name.trim(),
    type: "backend",
    backendConfig: {
      mode: "requests",
      description: draft.description,
      environment: draft.environment || null,
      variables: stripRows(draft.variables).map(({ key, value }) => ({ key, value })),
      headers: stripRows(draft.headers),
      requests: draft.requests.map((request) => ({
        ...request,
        headers: stripRows(request.headers),
        query: stripRows(request.query),
        assertions: request.assertions.filter((item) => !(item.target === "json" && !item.path.trim() && item.op === "exists")),
        extract: request.extract.filter((item) => item.name.trim()),
      })),
    },
  };
}

/** Names a request may reference: environment, suite variables and earlier extractions. */
export function knownVariables(draft, environment, uptoIndex = Infinity) {
  const names = new Set();
  for (const variable of environment?.variables || []) names.add(variable.key);
  for (const variable of draft.variables || []) if (variable.key?.trim()) names.add(variable.key.trim());
  draft.requests.forEach((request, index) => {
    if (index < uptoIndex) for (const item of request.extract) if (item.name?.trim()) names.add(item.name.trim());
  });
  return names;
}

/** {{names}} used by a request that nothing defines; shown as a warning before running. */
export function undefinedVariables(request, known) {
  const texts = [request.url, request.body, ...request.headers.flatMap((row) => [row.key, row.value]), ...request.query.flatMap((row) => [row.key, row.value]), ...request.assertions.map((item) => item.value)];
  const missing = new Set();
  for (const text of texts) {
    for (const match of String(text || "").matchAll(/\{\{\s*([^{}]+?)\s*\}\}/gu)) {
      const name = match[1].trim();
      if (!name.startsWith("$") && !known.has(name)) missing.add(name);
    }
  }
  return [...missing];
}

export function prettyBody(text) {
  if (!text) return "";
  try { return JSON.stringify(JSON.parse(text), null, 2); } catch { return text; }
}

/**
 * The environment variable whose address an endpoint of this OpenAPI document
 * lives under: same origin, and the longest tail of its path that the endpoint
 * path starts with (`…/api/v1` + `/api/v1/applications`).
 */
export function baseVariableFor(endpointPath, specUrl, variables) {
  let spec;
  try { spec = new URL(specUrl); } catch { return null; }
  const specDir = spec.pathname.replace(/\/[^/]*$/u, "");
  let best = null;
  for (const variable of variables || []) {
    if (variable.secret || !/^https?:\/\//iu.test(variable.value || "")) continue;
    let base;
    try { base = new URL(variable.value); } catch { continue; }
    if (base.origin !== spec.origin || /openapi/iu.test(variable.key)) continue;
    const segments = base.pathname.replace(/\/+$/u, "").split("/").filter(Boolean);
    let overlap = "";
    for (let index = 0; index <= segments.length; index += 1) {
      const tail = index === segments.length ? "" : `/${segments.slice(index).join("/")}`;
      if (endpointPath === tail || endpointPath.startsWith(`${tail}/`) || tail === "") { overlap = tail; break; }
    }
    const score = [overlap.length, specDir && base.pathname.startsWith(specDir) ? 1 : 0, -base.pathname.length];
    const better = !best || score.findIndex((value, index) => value !== best.score[index]) >= 0
      && score[score.findIndex((value, index) => value !== best.score[index])] > best.score[score.findIndex((value, index) => value !== best.score[index])];
    if (better) best = { key: variable.key, overlap, score };
  }
  return best;
}

/** A test skeleton for one endpoint of an OpenAPI document. */
export function endpointToScript(endpoint, { specUrl, variables, script = "", language = "javascript" }) {
  if (language !== "javascript") {
    const spec = new URL(specUrl);
    const specDir = spec.pathname.slice(0, spec.pathname.lastIndexOf("/"));
    const fullPath = `${specDir}${endpoint.path}`;
    const base = baseVariableFor(fullPath, specUrl, variables);
    const matchingBase = base?.overlap ? base : null;
    const variable = matchingBase?.key === "public_url" ? "public_secret_key" : "token";
    return nativeRequestToScript(language, script, {
      method: endpoint.method,
      target: matchingBase ? fullPath.slice(matchingBase.overlap.length) : `${spec.origin}${fullPath}`,
      baseKey: matchingBase?.key,
      query: endpoint.query.filter((item) => item.required).map(({ name }) => [name, ""]),
      headers: endpoint.auth.length ? [{ key: "Authorization", variable, prefix: "Bearer " }] : [],
      body: endpoint.body?.type === "json" ? JSON.stringify(endpoint.body.example ?? {}) : undefined,
      contentType: endpoint.body?.type === "json" ? "application/json" : undefined,
      multipart: endpoint.body?.type === "multipart",
      expected: Number(endpoint.statuses.find((code) => code.startsWith("2"))) || 200,
    });
  }
  const base = baseVariableFor(endpoint.path, specUrl, variables);
  const relative = (base ? endpoint.path.slice(base.overlap.length) : endpoint.path) || "/";
  const hasParams = /\{[^}]+\}/u.test(relative);
  const path = relative.replace(/\{([^}]+)\}/gu, (_match, name) => `\${env.${name.replace(/[^A-Za-z0-9_]/gu, "_")}}`);
  const quoted = hasParams ? `\`${path}\`` : JSON.stringify(path);
  // Reuse the script's own authorized client when it targets the same base address.
  const declares = (name) => new RegExp(`\\bconst\\s+${name}\\s*=`, "u").test(script || "");
  const client = base?.key === "core_url" && declares("api") ? "api" : base?.key === "public_url" && declares("pub") ? "pub" : null;
  const target = client ? quoted : base ? (hasParams ? `\`\${env.${base.key}}${path}\`` : `env.${base.key} + ${quoted}`) : quoted;
  const options = [];
  const required = endpoint.query.filter((item) => item.required);
  if (required.length) options.push(`query: { ${required.map((item) => `${/^[A-Za-z_$][\w$]*$/u.test(item.name) ? item.name : JSON.stringify(item.name)}: ""`).join(", ")} }`);
  if (!client && endpoint.auth.length) options.push(`headers: { Authorization: "Bearer " + /* token ya da anahtar */ "" }`);
  if (endpoint.body?.type === "json") options.push(`json: ${JSON.stringify(endpoint.body.example ?? {}, null, 2).replace(/\n/gu, "\n    ")}`);
  if (endpoint.body?.type === "multipart") options.push("body: form");
  const optional = endpoint.query.filter((item) => !item.required).map((item) => item.name);
  const success = endpoint.statuses.find((code) => code.startsWith("2")) || "200";
  const lines = [`test(${JSON.stringify(`${endpoint.method} ${relative}${endpoint.summary ? ` · ${endpoint.summary}` : ""}`)}, async () => {`];
  if (endpoint.body?.type === "multipart") lines.push("  const form = new FormData();", '  form.append("file", files.png());');
  if (optional.length) lines.push(`  // İsteğe bağlı sorgu parametreleri: ${optional.join(", ")}`);
  lines.push(`  const res = await ${client || "http"}.${endpoint.method.toLowerCase()}(${target}${options.length ? `, {\n    ${options.join(",\n    ")},\n  }` : ""});`);
  lines.push(`  expect(res).toHaveStatus(${success});`, "});", "");
  return lines.join("\n");
}
