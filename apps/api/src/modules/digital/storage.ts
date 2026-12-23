import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

/**
 * Storage interface with a local-filesystem driver. Keys are tenant-prefixed
 * so every church's media is isolated in the object store; an S3-compatible
 * driver can replace this per deployment without touching callers.
 */
export interface StoredFile {
  storageKey: string;
  sizeBytes: number;
  mimeType: string;
}

export function storageRoot(): string {
  return process.env.STORAGE_DIR ?? './.data/storage';
}

export function saveMediaFile(tenantId: string, filename: string, buffer: Buffer, mimeType: string): StoredFile {
  const safeExt = path.extname(filename).replace(/[^a-zA-Z0-9.]/g, '').slice(0, 10) || '.bin';
  const key = `${tenantId}/${randomUUID()}${safeExt}`;
  const abs = path.join(storageRoot(), key);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, buffer);
  return { storageKey: key, sizeBytes: buffer.length, mimeType };
}

export function readMediaFile(storageKey: string): Buffer {
  // Defense: keys are tenant-prefixed UUIDs; reject any traversal.
  if (storageKey.includes('..') || storageKey.startsWith('/')) {
    throw new Error('Invalid storage key');
  }
  const abs = path.join(storageRoot(), storageKey);
  if (!path.resolve(abs).startsWith(path.resolve(storageRoot()))) {
    throw new Error('Invalid storage key');
  }
  return fs.readFileSync(abs);
}
