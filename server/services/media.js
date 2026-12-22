import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { ensureDirectory } from './file-store.js';
import { redactSensitiveLogMessage } from '../utils/redaction.js';
import { mediaBucket, mongoObjectId } from './mongodb.js';

export const MEDIA_KINDS = Object.freeze(['image', 'video']);
const CONTENT_TYPES = Object.freeze({
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.webm': 'video/webm',
  '.mp4': 'video/mp4',
});

export const mediaUrl = (kind, id) => `/api/media/${kind}/${id}`;

/** Parse a media URL produced by this module; anything else yields null. */
export function parseMediaUrl(value) {
  const match = /^\/api\/media\/(image|video)\/([A-Za-z0-9-]+)$/u.exec(String(value || ''));
  return match ? { kind: match[1], id: match[2] } : null;
}

function artifactPath(value) {
  if (!value) return '';
  return String(typeof value === 'string' ? value : value.path || value.url || '');
}

/** Binary storage: MongoDB GridFS or a directory next to the JSON collections. */
function createBlobDriver({ engine, dataDir }) {
  if (engine === 'mongodb') {
    return {
      async put(kind, sourcePath, fileName) {
        const stream = (await mediaBucket(kind)).openUploadStream(fileName);
        await pipeline(fs.createReadStream(sourcePath), stream);
        return String(stream.id);
      },
      async open(kind, id) {
        const objectId = mongoObjectId(id);
        return objectId ? (await mediaBucket(kind)).openDownloadStream(objectId) : null;
      },
      async remove(kind, id) {
        const objectId = mongoObjectId(id);
        if (objectId) await (await mediaBucket(kind)).delete(objectId).catch(() => {});
      },
    };
  }
  const fileFor = (kind, id) => path.join(dataDir, 'media', kind, id);
  return {
    async put(kind, sourcePath) {
      const id = randomUUID();
      await ensureDirectory(path.dirname(fileFor(kind, id)));
      await fsp.copyFile(sourcePath, fileFor(kind, id));
      return id;
    },
    async open(kind, id) {
      return /^[A-Za-z0-9-]+$/u.test(id) ? fs.createReadStream(fileFor(kind, id)) : null;
    },
    async remove(kind, id) {
      if (/^[A-Za-z0-9-]+$/u.test(id)) await fsp.rm(fileFor(kind, id), { force: true });
    },
  };
}

/**
 * Durable screenshot/video storage with a per-workspace index. The index is the
 * single authority for ownership: a file is reachable only through an index
 * entry that carries the caller's workspace id.
 */
export function createMediaStore({ engine, dataDir, index }) {
  const blobs = createBlobDriver({ engine, dataDir });
  index.ensureIndex({ workspaceId: 1, createdAt: -1 });
  index.ensureIndex({ id: 1 });

  async function store(workspaceId, kind, absolutePath, result, originalPath) {
    const stat = await fsp.stat(absolutePath).catch(() => null);
    if (!stat?.isFile()) return null;
    const fileName = path.basename(absolutePath);
    const id = await blobs.put(kind, absolutePath, `${result.scenario}/${fileName}`);
    await index.insert({
      id,
      kind,
      workspaceId,
      fileName,
      originalPath,
      runId: result.runId,
      testName: result.scenario,
      status: result.status,
      contentType: CONTENT_TYPES[path.extname(fileName).toLowerCase()] || (kind === 'video' ? 'video/webm' : 'image/png'),
      length: stat.size,
      createdAt: result.finishedAt || result.startedAt || new Date().toISOString(),
    });
    await fsp.rm(absolutePath, { force: true }).catch(() => {});
    return mediaUrl(kind, id);
  }

  /**
   * Move a finished run's local artifacts into durable storage and return a
   * copy of the result whose artifact references are media URLs.
   */
  async function ingest(workspaceId, result, { rootDir }) {
    const clone = structuredClone(result);
    const converted = new Map();
    const conversionErrors = new Map();
    const convert = async (value, kind) => {
      const raw = artifactPath(value);
      if (!raw || parseMediaUrl(raw)) return raw || null;
      const key = `${kind}:${raw}`;
      if (!converted.has(key)) {
        const absolute = path.isAbsolute(raw) ? raw : path.resolve(rootDir, raw);
        try {
          converted.set(key, await store(workspaceId, kind, absolute, clone, raw));
        } catch (error) {
          conversionErrors.set(key, redactSensitiveLogMessage(error.message));
          converted.set(key, null);
        }
        if (!converted.get(key)) {
          const reason = conversionErrors.get(key) || 'Kanıt dosyası arşive aktarılırken bulunamadı.';
          conversionErrors.set(key, reason);
          const step = clone.steps?.find((item) => artifactPath(item.screenshot) === raw);
          (clone.logs ||= []).push({ timestamp: new Date().toISOString(), level: 'warning', message: `⚠️ Kanıt arşivlenemedi: ${reason}`, ...(step ? { stepId: step.stepId || step.id } : {}) });
        }
      }
      return converted.get(key);
    };
    const stepShots = (clone.steps || []).map((step) => step.screenshot).filter(Boolean);
    const screenshots = [...new Set([...stepShots, ...(clone.artifacts?.screenshots || [])].map(artifactPath))];
    const screenshotUrls = [];
    for (const value of screenshots) screenshotUrls.push(await convert(value, 'image'));
    const videoUrls = [];
    for (const value of clone.artifacts?.videos || []) videoUrls.push(await convert(value, 'video'));
    clone.artifacts = {
      screenshots: screenshotUrls.filter(Boolean),
      videos: [...new Set(videoUrls.filter(Boolean))],
    };
    clone.steps = await Promise.all((clone.steps || []).map(async (step) => {
      const screenshot = step.screenshot ? await convert(step.screenshot, 'image') : null;
      return { ...step, screenshot,
        ...(step.screenshot && !screenshot ? { screenshotStatus: 'failed', screenshotError: conversionErrors.get(`image:${artifactPath(step.screenshot)}`) || 'Ekran görüntüsü dosyası arşive aktarılırken bulunamadı.' } : {}),
      };
    }));
    return clone;
  }

  const find = (workspaceId, kind, id) => index.findOne({ workspaceId, kind, id: String(id) });

  async function open(workspaceId, kind, id) {
    const entry = await find(workspaceId, kind, id);
    if (!entry) return null;
    const stream = await blobs.open(kind, entry.id);
    return stream ? { stream, contentType: entry.contentType, length: entry.length, fileName: entry.fileName } : null;
  }

  async function read(workspaceId, kind, id) {
    const media = await open(workspaceId, kind, id);
    if (!media) return null;
    const chunks = [];
    for await (const chunk of media.stream) chunks.push(chunk);
    return { ...media, data: Buffer.concat(chunks) };
  }

  /** Delete the requested files; returns the URLs that were actually removed. */
  async function remove(workspaceId, items) {
    const removed = [];
    for (const item of items) {
      const entry = MEDIA_KINDS.includes(item?.kind) ? await find(workspaceId, item.kind, item.id) : null;
      if (!entry) continue;
      await blobs.remove(entry.kind, entry.id);
      await index.remove({ workspaceId, kind: entry.kind, id: entry.id });
      removed.push(mediaUrl(entry.kind, entry.id));
    }
    return removed;
  }

  /** Archive view: files grouped by the run that produced them, newest first. */
  async function listRuns(workspaceId, limit = 500) {
    const entries = await index.find({ workspaceId }, { sort: { createdAt: -1 }, limit: Math.max(1, Math.min(4_000, limit * 8)) });
    const groups = new Map();
    for (const entry of entries) {
      const runId = String(entry.runId || `legacy-media-${entry.testName}`);
      if (!groups.has(runId)) {
        groups.set(runId, {
          runId,
          scenario: entry.testName || 'Arşiv',
          status: entry.status || 'unknown',
          startedAt: entry.createdAt,
          artifacts: { screenshots: [], videos: [] },
        });
      }
      const stepNumber = String(entry.fileName || '').match(/(?:step|adım)[-_ ]?(\d+)/iu)?.[1];
      groups.get(runId).artifacts[entry.kind === 'video' ? 'videos' : 'screenshots'].push({
        url: mediaUrl(entry.kind, entry.id),
        id: entry.id,
        name: entry.fileName,
        size: entry.length,
        stepLabel: entry.kind === 'video'
          ? 'Test oturumu kaydı'
          : stepNumber ? `Adım ${String(Number(stepNumber)).padStart(2, '0')}` : 'Koşu ekran görüntüsü',
      });
    }
    for (const group of groups.values()) {
      group.artifacts.screenshots.sort((a, b) => {
        const number = (item) => Number(item.stepLabel.match(/(\d+)/u)?.[1] || Infinity);
        return number(a) - number(b) || a.name.localeCompare(b.name, undefined, { numeric: true });
      });
    }
    return [...groups.values()].slice(0, limit);
  }

  /** Erase every file of a workspace; used when the workspace itself is deleted. */
  async function removeAll(workspaceId) {
    const entries = await index.find({ workspaceId });
    for (const entry of entries) await blobs.remove(entry.kind, entry.id);
    await index.remove({ workspaceId });
    return entries.length;
  }

  return { ingest, open, read, remove, removeAll, listRuns };
}

export default createMediaStore;
