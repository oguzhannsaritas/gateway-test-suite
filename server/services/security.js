import fs from 'node:fs';
import path from 'node:path';
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  scrypt as scryptCallback,
  timingSafeEqual,
} from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCallback);
const KEY_LENGTH = 64;

/** Hash a password with a per-user salt. Format: scrypt$<salt>$<hash>. */
export async function hashPassword(password) {
  const salt = randomBytes(16);
  const derived = await scrypt(String(password), salt, KEY_LENGTH);
  return `scrypt$${salt.toString('base64url')}$${derived.toString('base64url')}`;
}

export async function verifyPassword(password, stored) {
  const [scheme, salt, hash] = String(stored || '').split('$');
  if (scheme !== 'scrypt' || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'base64url');
  const derived = await scrypt(String(password), Buffer.from(salt, 'base64url'), expected.length);
  return expected.length === derived.length && timingSafeEqual(expected, derived);
}

/** Opaque bearer token. Only its digest is ever stored. */
export function createToken(bytes = 32) {
  return randomBytes(bytes).toString('base64url');
}

export function digestToken(token) {
  return createHash('sha256').update(String(token)).digest('hex');
}

/**
 * Resolve the key used to encrypt third-party credentials at rest. Production
 * deployments must set APP_SECRET; a local install generates one on first use
 * so secrets are never written in plain text.
 */
export function resolveAppSecret({ dataDir, configured = process.env.APP_SECRET } = {}) {
  if (configured && String(configured).trim()) return String(configured).trim();
  const filePath = path.join(dataDir, 'app-secret.key');
  const readKey = () => {
    const value = fs.readFileSync(filePath, 'utf8').trim();
    // An empty key would make every secret decryptable with sha256('').
    if (!value) throw new Error(`${filePath} boş. Dosyayı yedekten geri yükle ya da APP_SECRET tanımla; yeni anahtar kayıtlı sırları okunamaz hale getirir.`);
    return value;
  };
  try {
    return readKey();
  } catch (error) {
    // Only a missing file may be replaced. Any other read error (permissions,
    // too many open files…) must not silently rotate the key and orphan every
    // stored secret.
    if (error?.code !== 'ENOENT') throw error;
  }
  const generated = randomBytes(32).toString('base64url');
  fs.mkdirSync(dataDir, { recursive: true });
  try {
    // 'wx' fails if another process created the key first; then use theirs.
    fs.writeFileSync(filePath, `${generated}\n`, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    return generated;
  } catch (error) {
    if (error?.code === 'EEXIST') return readKey();
    throw error;
  }
}

export function createSecretBox(secret) {
  const key = createHash('sha256').update(String(secret)).digest();
  return {
    seal(plainText) {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, iv);
      const body = Buffer.concat([cipher.update(String(plainText), 'utf8'), cipher.final()]);
      return ['v1', iv, cipher.getAuthTag(), body]
        .map((part) => (typeof part === 'string' ? part : part.toString('base64url')))
        .join('.');
    },
    open(sealed) {
      const [version, iv, tag, body] = String(sealed || '').split('.');
      if (version !== 'v1' || !iv || !tag || !body) return null;
      try {
        const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'));
        decipher.setAuthTag(Buffer.from(tag, 'base64url'));
        return Buffer.concat([decipher.update(Buffer.from(body, 'base64url')), decipher.final()]).toString('utf8');
      } catch {
        return null;
      }
    },
  };
}
