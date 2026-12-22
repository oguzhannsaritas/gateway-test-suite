import { lookup as dnsLookup } from 'node:dns/promises';

const MAX_BYTES = 12_000_000;
const METHODS = ['get', 'post', 'put', 'patch', 'delete'];

function httpError(message, statusCode) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

/** A small example value for a JSON schema, so a generated test starts with the right field names. */
function example(schema, spec, depth = 0, seen = new Set()) {
  if (!schema || depth > 4) return null;
  if (schema.$ref) {
    if (seen.has(schema.$ref)) return null;
    const target = schema.$ref.replace(/^#\//u, '').split('/').reduce((node, key) => node?.[key.replace(/~1/gu, '/').replace(/~0/gu, '~')], spec);
    return example(target, spec, depth, new Set([...seen, schema.$ref]));
  }
  if (schema.example !== undefined) return schema.example;
  if (schema.default !== undefined && schema.default !== null) return schema.default;
  const variant = (schema.anyOf || schema.oneOf)?.find((item) => item.type !== 'null') || schema.allOf?.[0];
  if (variant) return example(variant, spec, depth, seen);
  if (schema.enum?.length) return schema.enum[0];
  const type = Array.isArray(schema.type) ? schema.type.find((item) => item !== 'null') : schema.type;
  if (type === 'object' || schema.properties) {
    const required = new Set(schema.required || []);
    const entries = Object.entries(schema.properties || {});
    // Required fields are what a first request needs; optional ones stay out unless there are none.
    const chosen = entries.some(([key]) => required.has(key)) ? entries.filter(([key]) => required.has(key)) : entries.slice(0, 6);
    return Object.fromEntries(chosen.map(([key, value]) => [key, example(value, spec, depth + 1, seen)]));
  }
  if (type === 'array') return [example(schema.items, spec, depth + 1, seen)].filter((item) => item !== null);
  if (type === 'integer' || type === 'number') return 0;
  if (type === 'boolean') return false;
  if (schema.format === 'uuid') return '00000000-0000-4000-8000-000000000000';
  if (schema.format === 'date-time') return new Date().toISOString();
  if (schema.format === 'date') return new Date().toISOString().slice(0, 10);
  if (schema.format === 'email') return 'ornek@example.com';
  return '';
}

/** Condense an OpenAPI 3 document into the endpoint list the editor shows. */
export function summarizeOpenApi(spec) {
  if (!spec || typeof spec !== 'object' || !spec.paths) throw httpError('Bu adres bir OpenAPI dökümü döndürmedi (paths alanı yok).', 422);
  const endpoints = [];
  for (const [path, item] of Object.entries(spec.paths)) {
    for (const method of METHODS) {
      const operation = item?.[method];
      if (!operation) continue;
      const parameters = [...(item.parameters || []), ...(operation.parameters || [])].map((parameter) => (parameter.$ref
        ? parameter.$ref.replace(/^#\//u, '').split('/').reduce((node, key) => node?.[key], spec)
        : parameter)).filter(Boolean);
      const content = operation.requestBody?.content || {};
      const jsonBody = content['application/json']?.schema;
      const security = operation.security ?? spec.security ?? [];
      endpoints.push({
        method: method.toUpperCase(),
        path,
        summary: String(operation.summary || operation.operationId || '').slice(0, 160),
        tag: String(operation.tags?.[0] || 'Diğer').slice(0, 60),
        deprecated: Boolean(operation.deprecated),
        query: parameters.filter((parameter) => parameter.in === 'query').map((parameter) => ({ name: parameter.name, required: Boolean(parameter.required) })).slice(0, 40),
        body: jsonBody ? { type: 'json', example: example(jsonBody, spec) } : content['multipart/form-data'] ? { type: 'multipart' } : null,
        auth: security.flatMap((entry) => Object.keys(entry)),
        statuses: Object.keys(operation.responses || {}).filter((code) => /^\d{3}$/u.test(code)).slice(0, 12),
      });
    }
  }
  endpoints.sort((a, b) => a.tag.localeCompare(b.tag) || a.path.localeCompare(b.path) || a.method.localeCompare(b.method));
  return { title: String(spec.info?.title || 'API'), version: String(spec.info?.version || ''), endpoints };
}

const MAX_REDIRECTS = 3;
const METADATA_HOSTS = new Set(['metadata', 'metadata.google.internal', 'metadata.azure.com', 'instance-data', 'instance-data.ec2.internal']);

/**
 * Link-local addresses are where cloud metadata services live (169.254.169.254,
 * fd00:ec2::254). Loopback and private ranges stay allowed: the backend team
 * loads OpenAPI from a core service running on its own machine.
 */
export function isBlockedAddress(address) {
  const value = String(address || '').toLowerCase().replace(/^\[|\]$/gu, '');
  const mapped = value.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/u)?.[1];
  const ip = mapped || value;
  if (/^169\.254\./u.test(ip)) return true;
  if (/^fe[89ab][0-9a-f]:/u.test(ip)) return true;
  return ip === 'fd00:ec2::254';
}

async function assertAllowedHost(url, lookup) {
  const host = url.hostname.toLowerCase().replace(/\.$/u, '');
  if (METADATA_HOSTS.has(host) || isBlockedAddress(host)) throw httpError('Bu adres okunamaz.', 400);
  if (!lookup) return;
  let addresses = [];
  try { addresses = await lookup(host.replace(/^\[|\]$/gu, ''), { all: true }); } catch { return; }
  if (addresses.some((entry) => isBlockedAddress(entry.address))) throw httpError('Bu adres okunamaz.', 400);
}

async function readLimited(response) {
  const declared = Number(response.headers?.get?.('content-length'));
  if (Number.isFinite(declared) && declared > MAX_BYTES) throw httpError('OpenAPI dökümü çok büyük.', 413);
  if (!response.body?.getReader) {
    const text = await response.text();
    if (text.length > MAX_BYTES) throw httpError('OpenAPI dökümü çok büyük.', 413);
    return text;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BYTES) {
      await reader.cancel().catch(() => {});
      throw httpError('OpenAPI dökümü çok büyük.', 413);
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))).toString('utf8');
}

/** Download and summarize an OpenAPI document so the team can pick endpoints from the live contract. */
export async function loadOpenApi(input, { fetch: fetchFn = globalThis.fetch, lookup = dnsLookup } = {}) {
  let url;
  try { url = new URL(String(input || '').trim()); } catch { throw httpError('Geçerli bir OpenAPI adresi gir (ör. https://…/openapi.json).', 400); }
  let response;
  for (let hop = 0; ; hop += 1) {
    if (!['http:', 'https:'].includes(url.protocol)) throw httpError('Yalnızca http(s) adresleri okunabilir.', 400);
    await assertAllowedHost(url, lookup);
    try { response = await fetchFn(url, { headers: { accept: 'application/json' }, redirect: 'manual', signal: AbortSignal.timeout(20_000) }); } catch (error) {
      throw httpError(`OpenAPI dökümü okunamadı: ${error?.cause?.code || error?.message}`, 502);
    }
    const location = response.status >= 300 && response.status < 400 ? response.headers?.get?.('location') : null;
    if (!location) break;
    if (hop >= MAX_REDIRECTS) throw httpError('OpenAPI adresi çok fazla yönlendirme yaptı.', 502);
    try { url = new URL(location, url); } catch { throw httpError('OpenAPI adresi geçersiz bir yönlendirme döndü.', 502); }
  }
  if (!response.ok) throw httpError(`OpenAPI adresi HTTP ${response.status} döndü. Bu ortamda döküm kapalı olabilir.`, 502);
  const text = await readLimited(response);
  let spec;
  try { spec = JSON.parse(text); } catch { throw httpError('Adres JSON döndürmedi. openapi.json adresini kullan (YAML desteklenmez).', 422); }
  return { url: url.toString(), ...summarizeOpenApi(spec) };
}
