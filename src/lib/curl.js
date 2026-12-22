/**
 * Turn a pasted cURL command into a request draft. Covers what browsers'
 * "Copy as cURL" and API docs produce: method, URL, headers, data and basic auth.
 */

const SIMPLE_ESCAPES = { a: "\x07", b: "\b", e: "\x1b", E: "\x1b", f: "\f", n: "\n", r: "\r", t: "\t", v: "\v", "\\": "\\", "'": "'", '"': '"', "?": "?" };

/**
 * One escape inside bash's $'…' quoting, starting at the backslash. Chrome's
 * "Copy as cURL" writes "!" as \u0021 there, so \u, \x and octal must decode.
 * Returns the decoded text and how many characters were consumed.
 */
function ansiEscape(source, index) {
  const rest = source.slice(index + 1);
  const code = (digits, radix) => {
    const value = Number.parseInt(digits, radix);
    return Number.isFinite(value) && value <= 0x10ffff ? String.fromCodePoint(value) : "";
  };
  let match;
  if ((match = rest.match(/^u([0-9a-fA-F]{1,4})/u))) return [code(match[1], 16), match[0].length + 1];
  if ((match = rest.match(/^U([0-9a-fA-F]{1,8})/u))) return [code(match[1], 16), match[0].length + 1];
  if ((match = rest.match(/^x([0-9a-fA-F]{1,2})/u))) return [code(match[1], 16), match[0].length + 1];
  if ((match = rest.match(/^([0-7]{1,3})/u))) return [code(match[1], 8), match[0].length + 1];
  if ((match = rest.match(/^c(.)/u))) return [String.fromCharCode(match[1].charCodeAt(0) & 0x1f), 3];
  const next = rest[0];
  return [next in SIMPLE_ESCAPES ? SIMPLE_ESCAPES[next] : `\\${next}`, 2];
}

/** Base64 of UTF-8 bytes; btoa alone throws on characters such as "ş". */
function base64Utf8(text) {
  let binary = "";
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
  return btoa(binary);
}

const decodeFormPart = (value) => { try { return decodeURIComponent(String(value).replace(/\+/gu, " ")); } catch { return value; } };

function tokenize(input) {
  const source = String(input ?? "").replace(/\\\r?\n/gu, " ").replace(/\^\r?\n/gu, " ").trim();
  const tokens = [];
  let current = "";
  let quote = null;
  let started = false;
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (quote === "'") {
      if (char === "'") quote = null; else current += char;
    } else if (quote === '"') {
      if (char === '"') quote = null;
      else if (char === "\\" && index + 1 < source.length && '"\\$`'.includes(source[index + 1])) { current += source[index + 1]; index += 1; }
      else current += char;
    } else if (quote === "$'") {
      if (char === "'") quote = null;
      else if (char === "\\" && index + 1 < source.length) {
        const [text, consumed] = ansiEscape(source, index);
        current += text;
        index += consumed - 1;
      } else current += char;
    } else if (char === "$" && source[index + 1] === "'") { quote = "$'"; started = true; index += 1; }
    else if (char === "'" || char === '"') { quote = char; started = true; }
    else if (/\s/u.test(char)) {
      if (started || current) { tokens.push(current); current = ""; started = false; }
    } else if (char === "\\" && index + 1 < source.length) { current += source[index + 1]; index += 1; }
    else current += char;
  }
  if (quote) throw new Error("cURL komutunda kapanmamış tırnak var.");
  if (started || current) tokens.push(current);
  return tokens;
}

const DATA_FLAGS = new Set(["-d", "--data", "--data-raw", "--data-binary", "--data-ascii", "--json"]);
const VALUE_FLAGS = new Set(["-o", "--output", "-m", "--max-time", "--connect-timeout", "-A", "--user-agent", "-e", "--referer", "-b", "--cookie", "-x", "--proxy", "--retry", "-w", "--write-out", "--cacert", "--cert", "--key"]);

export function parseCurl(input) {
  const tokens = tokenize(input);
  if (!tokens.length || tokens[0].toLowerCase() !== "curl") throw new Error("Komut \"curl\" ile başlamalı.");
  let method = null;
  let url = null;
  const headers = [];
  const data = [];
  let json = false;
  let forceGet = false;

  for (let index = 1; index < tokens.length; index += 1) {
    const token = tokens[index];
    const next = () => {
      index += 1;
      if (index >= tokens.length) throw new Error(`${token} seçeneğinin değeri eksik.`);
      return tokens[index];
    };
    if (token === "-X" || token === "--request") method = next().toUpperCase();
    else if (/^-X[A-Za-z]+$/u.test(token)) method = token.slice(2).toUpperCase();
    else if (token === "-H" || token === "--header") {
      const header = next();
      const separator = header.indexOf(":");
      if (separator > 0) headers.push({ key: header.slice(0, separator).trim(), value: header.slice(separator + 1).trim(), enabled: true });
    } else if (DATA_FLAGS.has(token)) {
      data.push(next());
      if (token === "--json") json = true;
    } else if (token === "--data-urlencode") data.push(next());
    else if (token === "-u" || token === "--user") {
      headers.push({ key: "Authorization", value: `Basic ${base64Utf8(next())}`, enabled: true });
    } else if (token === "-b" || token === "--cookie") headers.push({ key: "Cookie", value: next(), enabled: true });
    else if (token === "-A" || token === "--user-agent") headers.push({ key: "User-Agent", value: next(), enabled: true });
    else if (token === "-G" || token === "--get") forceGet = true;
    else if (token === "-I" || token === "--head") method = "HEAD";
    else if (token === "--url") url = next();
    else if (VALUE_FLAGS.has(token)) next();
    else if (token.startsWith("-")) { /* flags without a value: -s, -L, -k, --compressed… */ }
    else if (!url) url = token;
  }
  if (!url) throw new Error("cURL komutunda URL bulunamadı.");
  if (!/^https?:\/\//iu.test(url) && !url.startsWith("{{")) url = `https://${url}`;

  const query = [];
  let cleanUrl = url;
  const mark = url.indexOf("?");
  if (mark >= 0) {
    cleanUrl = url.slice(0, mark);
    for (const pair of url.slice(mark + 1).split("&").filter(Boolean)) {
      const [rawKey, ...rest] = pair.split("=");
      query.push({ key: decodeFormPart(rawKey), value: decodeFormPart(rest.join("=")), enabled: true });
    }
  }

  let body = data.join("&");
  if (forceGet && body) {
    // Query values are encoded again when the request is sent, so store them decoded.
    for (const pair of body.split("&").filter(Boolean)) { const [key, ...rest] = pair.split("="); query.push({ key: decodeFormPart(key), value: decodeFormPart(rest.join("=")), enabled: true }); }
    body = "";
  }
  const originalContentType = headers.find((header) => header.key.toLowerCase() === "content-type")?.value;
  const contentType = originalContentType?.toLowerCase() || "";
  let bodyType = "none";
  if (body) {
    let looksJson = json || contentType.includes("json");
    if (!looksJson) { try { JSON.parse(body); looksJson = true; } catch { /* not JSON */ } }
    if (looksJson) {
      bodyType = "json";
      try { body = JSON.stringify(JSON.parse(body), null, 2); } catch { /* keep as typed */ }
    } else bodyType = contentType.includes("x-www-form-urlencoded") || !contentType ? "form" : "text";
  }
  const resolvedMethod = method || (forceGet ? "GET" : body ? "POST" : "GET");
  // Content-Type is derived from the body type; keeping both would only invite drift.
  const keptHeaders = headers.filter((header) => !(bodyType !== "none" && header.key.toLowerCase() === "content-type") && header.key.toLowerCase() !== "content-length");
  return { method: resolvedMethod, url: cleanUrl, headers: keptHeaders, query, bodyType, body, ...(originalContentType ? { contentType: originalContentType } : {}) };
}

export default parseCurl;
