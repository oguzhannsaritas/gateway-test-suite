import { randomUUID } from 'node:crypto';
import { ValidationError } from '../utils/validation.js';
import { validateVariableName } from '../utils/backend-validation.js';

const MAX_VARIABLES = 100;
const MAX_ENVIRONMENTS = 50;

function notFound() {
  const error = new Error('Ortam bulunamadı.');
  error.statusCode = 404;
  return error;
}

/**
 * Environments of one workspace: named sets of variables (base URLs, keys,
 * credentials) that backend tests reference as {{name}}. Secret values are
 * encrypted at rest and never leave the server again; the UI only learns that
 * a value exists.
 */
export function createEnvironmentStore({ environments, secretBox }) {
  const publicView = (environment) => ({
    id: environment.id,
    name: environment.name,
    description: environment.description || '',
    production: Boolean(environment.production),
    variables: environment.variables.map((variable) => (variable.secret
      ? { key: variable.key, secret: true, value: '', hasValue: Boolean(variable.sealed) }
      : { key: variable.key, secret: false, value: variable.value ?? '' })),
    updatedAt: environment.updatedAt,
    updatedBy: environment.updatedBy || null,
  });

  async function list() {
    return (await environments.find({}, { sort: { name: 1 } })).map(publicView);
  }

  async function get(id) {
    const environment = await environments.findOne({ id: String(id) });
    if (!environment) throw notFound();
    return publicView(environment);
  }

  async function save(input, { author } = {}) {
    const name = String(input?.name ?? '').trim().slice(0, 80);
    if (!name) throw new ValidationError('Ortam adı gerekli.');
    const existing = input?.id ? await environments.findOne({ id: String(input.id) }) : null;
    if (input?.id && !existing) throw notFound();
    const sameName = await environments.findOne({ name });
    if (sameName && sameName.id !== existing?.id) throw new ValidationError(`"${name}" adında bir ortam zaten var.`);
    if (!existing && (await environments.count({})) >= MAX_ENVIRONMENTS) throw new ValidationError(`En fazla ${MAX_ENVIRONMENTS} ortam oluşturulabilir.`);

    const rows = Array.isArray(input?.variables) ? input.variables : [];
    if (rows.length > MAX_VARIABLES) throw new ValidationError(`Bir ortam en fazla ${MAX_VARIABLES} değişken içerebilir.`);
    const previous = new Map((existing?.variables || []).map((variable) => [variable.key, variable]));
    const seen = new Set();
    const variables = rows.filter((row) => String(row?.key ?? '').trim()).map((row) => {
      const key = validateVariableName(row.key);
      if (seen.has(key)) throw new ValidationError(`"${key}" değişkeni birden fazla kez tanımlanmış.`);
      seen.add(key);
      const value = String(row.value ?? '').slice(0, 8_000);
      if (!row.secret) return { key, secret: false, value };
      // An empty secret keeps the stored value: the UI never receives it back.
      const kept = previous.get(key);
      if (!value && kept?.secret && kept.sealed) return { key, secret: true, sealed: kept.sealed };
      return { key, secret: true, sealed: value ? secretBox.seal(value) : null };
    });

    const environment = {
      id: existing?.id || randomUUID(),
      name,
      description: String(input?.description ?? '').slice(0, 500),
      // A live environment: the panel asks before running a test against it.
      production: input?.production === undefined ? Boolean(existing?.production) : Boolean(input.production),
      variables,
      createdAt: existing?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      updatedBy: author || existing?.updatedBy || null,
    };
    await environments.upsert({ id: environment.id }, environment);
    return publicView(environment);
  }

  async function remove(id) {
    return { id: String(id), deleted: (await environments.remove({ id: String(id) })) > 0 };
  }

  /** Decrypted variables for the engine. Never send this to a client. */
  async function resolve(id) {
    if (!id) return [];
    const environment = await environments.findOne({ id: String(id) });
    if (!environment) {
      const error = new Error('Testin bağlı olduğu ortam silinmiş. Testi açıp bir ortam seç.');
      error.statusCode = 409;
      error.code = 'ENVIRONMENT_MISSING';
      throw error;
    }
    return environment.variables.map((variable) => ({
      key: variable.key,
      value: variable.secret ? (variable.sealed ? secretBox.open(variable.sealed) ?? '' : '') : variable.value ?? '',
      secret: Boolean(variable.secret),
    }));
  }

  return { list, get, save, remove, resolve };
}

export default createEnvironmentStore;
