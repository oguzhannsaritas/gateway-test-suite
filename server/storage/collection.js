import path from 'node:path';
import { readJson, writeJsonAtomic } from '../services/file-store.js';
import { mongoDatabase } from '../services/mongodb.js';

/**
 * A deliberately small document-collection contract shared by MongoDB and the
 * JSON-file fallback. Every store in the application is written once against
 * this contract, so the two storage engines can never drift apart.
 *
 * Filters are plain equality maps; keys may use dot paths ("artifacts.videos").
 * An array-valued field matches when it contains the requested value, which
 * mirrors MongoDB's own equality semantics.
 */

function valueAt(document, dottedPath) {
  return dottedPath.split('.').reduce((value, key) => (value == null ? undefined : value[key]), document);
}

const RANGE_OPERATORS = { $gte: (order) => order >= 0, $gt: (order) => order > 0, $lte: (order) => order <= 0, $lt: (order) => order < 0 };

function matches(document, filter) {
  return Object.entries(filter).every(([key, expected]) => {
    const actual = valueAt(document, key);
    // Range filters ({ startedAt: { $gte: iso } }) behave as in MongoDB.
    if (expected && typeof expected === 'object' && !Array.isArray(expected) && Object.keys(expected).some((operator) => operator in RANGE_OPERATORS)) {
      return actual !== undefined && actual !== null
        && Object.entries(expected).every(([operator, bound]) => RANGE_OPERATORS[operator]?.(compare(actual, bound)) ?? false);
    }
    if (Array.isArray(actual) && !Array.isArray(expected)) return actual.includes(expected);
    return actual === expected;
  });
}

function compare(left, right) {
  if (left === right) return 0;
  if (left === undefined || left === null) return -1;
  if (right === undefined || right === null) return 1;
  return left < right ? -1 : 1;
}

function sorted(documents, sort) {
  const rules = Object.entries(sort || {});
  if (!rules.length) return documents;
  return [...documents].sort((a, b) => {
    for (const [key, direction] of rules) {
      const result = compare(valueAt(a, key), valueAt(b, key)) * (direction < 0 ? -1 : 1);
      if (result) return result;
    }
    return 0;
  });
}

/** Apply a $set-style change set; dotted keys update nested fields like MongoDB. */
function applyChanges(row, changes) {
  const next = { ...row };
  for (const [key, value] of Object.entries(changes)) {
    if (!key.includes('.')) {
      next[key] = value;
      continue;
    }
    const parts = key.split('.');
    let target = next;
    for (const part of parts.slice(0, -1)) {
      target[part] = target[part] && typeof target[part] === 'object' && !Array.isArray(target[part]) ? { ...target[part] } : {};
      target = target[part];
    }
    target[parts.at(-1)] = value;
  }
  return next;
}

function withoutId(document) {
  if (!document) return null;
  const { _id, ...rest } = document;
  return rest;
}

export function createMongoCollection(name, database = mongoDatabase) {
  const collection = async () => (await database()).collection(name);
  const indexes = [];
  let indexed = null;

  async function ready(write = false) {
    const target = await collection();
    if (!indexed) {
      indexed = Promise.all(indexes.map(async ([spec, options]) => {
        try {
          await target.createIndex(spec, options);
        } catch (cause) {
          const label = options.name || Object.entries(spec).map(([key, order]) => `${key}_${order}`).join('_');
          const error = new Error(`MongoDB index ${name}.${label} could not be created (code ${cause.code || 'unknown'}).`);
          console.error(error.message);
          if (options.unique) return error;
        }
        return null;
      }));
    }
    const pending = indexed;
    const errors = await pending;
    const failure = errors.find(Boolean);
    if (failure) {
      if (indexed === pending) indexed = null;
      if (write) throw failure;
    }
    return target;
  }

  return {
    name,
    ensureIndex(spec, options = {}) {
      indexes.push([spec, options]);
      indexed = null;
    },
    async find(filter = {}, { sort, limit, skip = 0, fields } = {}) {
      const projection = { _id: 0, ...Object.fromEntries((fields || []).map((field) => [field, 1])) };
      let cursor = (await ready()).find(filter, { projection });
      if (sort) cursor = cursor.sort(sort);
      if (skip) cursor = cursor.skip(skip);
      if (limit) cursor = cursor.limit(limit);
      return cursor.toArray();
    },
    async findOne(filter = {}) {
      return (await ready()).findOne(filter, { projection: { _id: 0 } });
    },
    async insert(document) {
      await (await ready(true)).insertOne({ ...document });
      return document;
    },
    async upsert(filter, document) {
      await (await ready(true)).replaceOne(filter, { ...document }, { upsert: true });
      return document;
    },
    async upsertKeeping(filter, document, fields) {
      // Replace the definition, preserving independently managed fields from the
      // document as it exists at write time. $literal keeps user input as data.
      const preserved = Object.fromEntries(fields.map((key) => [key, `$${key}`]));
      return (await ready(true)).findOneAndUpdate(filter, [
        { $replaceWith: { $mergeObjects: [{ $literal: document }, preserved] } },
      ], { upsert: true, returnDocument: 'after', projection: { _id: 0 } });
    },
    async patch(filter, changes) {
      const result = await (await ready(true)).updateMany(filter, { $set: changes });
      return result.modifiedCount;
    },
    async remove(filter = {}) {
      const result = await (await ready(true)).deleteMany(filter);
      return result.deletedCount;
    },
    async count(filter = {}) {
      return (await ready()).countDocuments(filter);
    },
  };
}

export function createFileCollection(filePath) {
  let queue = Promise.resolve();
  // Unique indexes, enforced like MongoDB's so both engines reject the same
  // duplicates (two simultaneous registrations of one username, for example).
  // Rows missing an indexed field are not compared, and a write that leaves a
  // row's indexed values unchanged is never refused, so data written before
  // this check existed keeps working.
  const uniqueIndexes = [];

  function assertUnique(rows, candidate, skipIndex = -1) {
    const previous = skipIndex >= 0 ? rows[skipIndex] : undefined;
    for (const fields of uniqueIndexes) {
      const values = fields.map((field) => valueAt(candidate, field));
      if (values.some((value) => value === undefined || value === null)) continue;
      if (previous && fields.every((field, position) => compare(valueAt(previous, field), values[position]) === 0)) continue;
      const clash = rows.some((row, index) => index !== skipIndex
        && fields.every((field, position) => compare(valueAt(row, field), values[position]) === 0));
      if (clash) {
        const error = new Error(`Duplicate key in ${path.basename(filePath)}: ${fields.join(', ')}`);
        error.code = 11000;
        throw error;
      }
    }
  }

  async function read() {
    const rows = await readJson(filePath, []);
    if (!Array.isArray(rows)) {
      const error = new Error(`Invalid collection in ${path.basename(filePath)}; expected an array. Existing data was left unchanged.`);
      error.code = 'INVALID_COLLECTION';
      throw error;
    }
    return rows;
  }

  /** Serialize read-modify-write cycles so concurrent requests cannot lose updates. */
  function mutate(operation) {
    const run = queue.then(async () => {
      const rows = await read();
      const outcome = await operation(rows);
      if (outcome.rows) await writeJsonAtomic(filePath, outcome.rows);
      return outcome.value;
    });
    queue = run.catch(() => {});
    return run;
  }

  return {
    name: path.basename(filePath, '.json'),
    ensureIndex(spec = {}, options = {}) {
      const fields = Object.keys(spec);
      if (options.unique && fields.length && !uniqueIndexes.some((existing) => existing.join() === fields.join())) uniqueIndexes.push(fields);
    },
    async find(filter = {}, { sort, limit, skip = 0, fields } = {}) {
      await queue;
      const rows = sorted((await read()).filter((row) => matches(row, filter)), sort);
      return rows.slice(skip, limit ? skip + limit : undefined)
        .map((row) => fields ? Object.fromEntries(fields.map((field) => [field, row[field]])) : withoutId(row));
    },
    async findOne(filter = {}) {
      await queue;
      return withoutId((await read()).find((row) => matches(row, filter)));
    },
    insert(document) {
      return mutate((rows) => {
        assertUnique(rows, document);
        return { rows: [...rows, { ...document }], value: document };
      });
    },
    upsert(filter, document) {
      return mutate((rows) => {
        const index = rows.findIndex((row) => matches(row, filter));
        assertUnique(rows, document, index);
        const next = [...rows];
        if (index >= 0) next[index] = { ...document };
        else next.push({ ...document });
        return { rows: next, value: document };
      });
    },
    upsertKeeping(filter, document, fields) {
      return mutate((rows) => {
        const index = rows.findIndex((row) => matches(row, filter));
        const next = { ...document };
        const previous = rows[index];
        for (const key of fields) {
          if (previous && Object.hasOwn(previous, key)) next[key] = previous[key];
        }
        assertUnique(rows, next, index);
        if (index < 0) rows.push(next);
        else rows[index] = next;
        return { rows, value: next };
      });
    },
    patch(filter, changes) {
      return mutate((rows) => {
        let modified = 0;
        const next = rows.map((row) => {
          if (!matches(row, filter)) return row;
          modified += 1;
          return applyChanges(row, changes);
        });
        next.forEach((row, index) => {
          if (row !== rows[index]) assertUnique(rows.map((item, position) => (position === index ? item : next[position])), row, index);
        });
        return { rows: modified ? next : null, value: modified };
      });
    },
    remove(filter = {}) {
      return mutate((rows) => {
        const next = rows.filter((row) => !matches(row, filter));
        return { rows: next.length === rows.length ? null : next, value: rows.length - next.length };
      });
    },
    async count(filter = {}) {
      await queue;
      return (await read()).filter((row) => matches(row, filter)).length;
    },
  };
}

/**
 * Bind a collection to one workspace: every read is filtered by it and every
 * write is stamped with it, so a route can never reach another tenant's data
 * by forgetting a filter.
 */
export function scopeCollection(collection, scope) {
  const strip = (document) => {
    if (!document) return null;
    const rest = { ...document };
    for (const key of Object.keys(scope)) delete rest[key];
    return rest;
  };
  return {
    name: collection.name,
    async find(filter = {}, options) {
      return (await collection.find({ ...filter, ...scope }, options)).map(strip);
    },
    async findOne(filter = {}) {
      return strip(await collection.findOne({ ...filter, ...scope }));
    },
    async insert(document) {
      await collection.insert({ ...document, ...scope });
      return document;
    },
    async upsert(filter, document) {
      await collection.upsert({ ...filter, ...scope }, { ...document, ...scope });
      return document;
    },
    async upsertKeeping(filter, document, fields) {
      return strip(await collection.upsertKeeping({ ...filter, ...scope }, { ...document, ...scope }, fields));
    },
    patch: (filter, changes) => collection.patch({ ...filter, ...scope }, changes),
    remove: (filter = {}) => collection.remove({ ...filter, ...scope }),
    count: (filter = {}) => collection.count({ ...filter, ...scope }),
  };
}

/** Resolve named collections for the configured storage engine. */
export function createCollections({ engine, dataDir }) {
  const cache = new Map();
  return (name) => {
    if (!cache.has(name)) {
      cache.set(name, engine === 'mongodb'
        ? createMongoCollection(name)
        : createFileCollection(path.join(dataDir, `${name.toLowerCase().replace(/\s+/gu, '-')}.json`)));
    }
    return cache.get(name);
  };
}
