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

/** Hard cap for sermon audio uploads (audit round 3, H2). */
export const MAX_AUDIO_UPLOAD_BYTES = Number(process.env.MAX_AUDIO_UPLOAD_BYTES ?? 150 * 1024 * 1024);

/**
 * Audio types accepted for public sermon streaming. Anything else — most
 * importantly text/html — must never reach the public stream route: it was
 * previously accepted, published and served inline as text/html, i.e. a
 * stored script-injection vector (audit round 3, H2).
 */
const AUDIO_MIME_ALLOWLIST = new Set([
  'audio/mpeg',
  'audio/mp3',
  'audio/ogg',
  'audio/opus',
  'audio/wav',
  'audio/x-wav',
  'audio/wave',
  'audio/mp4',
  'audio/x-m4a',
  'audio/m4a',
  'audio/aac',
  'audio/flac',
  'audio/webm',
]);

const AUDIO_EXT_ALLOWLIST = new Set(['.mp3', '.ogg', '.opus', '.wav', '.m4a', '.mp4', '.aac', '.flac', '.webm']);

/**
 * Content sniffing: the bytes must look like the claimed audio type. A
 * renamed HTML file fails here even with a spoofed Content-Type, because
 * the public stream route only serves sniffed-audio content.
 */
export function looksLikeAudio(buffer: Buffer): boolean {
  if (buffer.length < 12) return false;
  // MP3: ID3v2 tag or an MPEG frame sync (0xFFF Ex/Fx).
  if (buffer.subarray(0, 3).toString('latin1') === 'ID3') return true;
  if (buffer[0] === 0xff && (buffer[1] & 0xe6) === 0xe2) return true; // MPEG ADTS/AAC/Layer III
  // Ogg container (Vorbis/Opus).
  if (buffer.subarray(0, 4).toString('latin1') === 'OggS') return true;
  // WAV: RIFF....WAVE.
  if (buffer.subarray(0, 4).toString('latin1') === 'RIFF' && buffer.subarray(8, 12).toString('latin1') === 'WAVE') {
    return true;
  }
  // MP4/M4A: size(4) 'ftyp' brand(4).
  if (buffer.subarray(4, 8).toString('latin1') === 'ftyp') return true;
  // FLAC.
  if (buffer.subarray(0, 4).toString('latin1') === 'fLaC') return true;
  // WebM/Matroska.
  if (buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3) return true;
  return false;
}

/**
 * Full upload gate (audit round 3, H2): declared MIME type, file extension,
 * size cap AND actual content must all agree on audio. Throws on rejection.
 */
export function assertValidAudioUpload(input: {
  buffer: Buffer;
  mimeType?: string;
  originalname: string;
}): void {
  const mime = (input.mimeType ?? '').toLowerCase().split(';')[0].trim();
  if (!AUDIO_MIME_ALLOWLIST.has(mime)) {
    throw new Error(
      `Sermon audio must be an audio file (mp3, m4a, wav, ogg, opus, aac, flac or webm) — received ${mime || 'no content type'}.`,
    );
  }
  const ext = path.extname(input.originalname).toLowerCase();
  if (!AUDIO_EXT_ALLOWLIST.has(ext)) {
    throw new Error(`File extension "${ext || '(none)'}" is not an allowed audio extension.`);
  }
  if (input.buffer.length === 0) throw new Error('The uploaded file is empty.');
  if (input.buffer.length > MAX_AUDIO_UPLOAD_BYTES) {
    throw new Error(`File exceeds the ${Math.round(MAX_AUDIO_UPLOAD_BYTES / (1024 * 1024))} MB sermon audio limit.`);
  }
  if (!looksLikeAudio(input.buffer)) {
    throw new Error('The file content is not audio (content verification failed).');
  }
}

/** Normalise to a safe audio content type for STORAGE (never client claims). */
export function normaliseAudioMime(mimeType?: string | null): string {
  const mime = (mimeType ?? '').toLowerCase().split(';')[0].trim();
  if (AUDIO_MIME_ALLOWLIST.has(mime)) return mime;
  return 'application/octet-stream';
}

// ── Image uploads (member photos, branding logos) ─────────────────────────

/** Hard cap for uploaded images (default 5 MB). */
export const MAX_IMAGE_UPLOAD_BYTES = Number(process.env.MAX_IMAGE_UPLOAD_BYTES ?? 5 * 1024 * 1024);

/** SVG is intentionally excluded to prevent stored script execution (XSS). */
const IMAGE_MIME_ALLOWLIST = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
]);

const IMAGE_EXT_ALLOWLIST = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);

/** Magic-byte sniffing for JPEG, PNG, GIF, and WebP. */
export function looksLikeImage(buffer: Buffer): boolean {
  if (buffer.length < 12) return false;
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return true;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return true;
  }
  // GIF: GIF87a or GIF89a
  const gifHeader = buffer.subarray(0, 6).toString('latin1');
  if (gifHeader === 'GIF87a' || gifHeader === 'GIF89a') return true;
  // WebP: RIFF....WEBP
  if (buffer.subarray(0, 4).toString('latin1') === 'RIFF' && buffer.subarray(8, 12).toString('latin1') === 'WEBP') {
    return true;
  }
  return false;
}

/** Validate declared MIME, file extension, size cap, and magic bytes for images. */
export function assertValidImageUpload(input: {
  buffer: Buffer;
  mimeType?: string;
  originalname: string;
}): void {
  const mime = (input.mimeType ?? '').toLowerCase().split(';')[0].trim();
  if (!IMAGE_MIME_ALLOWLIST.has(mime)) {
    throw new Error(
      `Image must be JPEG, PNG, WebP, or GIF — received ${mime || 'no content type'}.`,
    );
  }
  const ext = path.extname(input.originalname).toLowerCase();
  if (!IMAGE_EXT_ALLOWLIST.has(ext)) {
    throw new Error(`File extension "${ext || '(none)'}" is not an allowed image extension.`);
  }
  if (input.buffer.length === 0) throw new Error('The uploaded image is empty.');
  if (input.buffer.length > MAX_IMAGE_UPLOAD_BYTES) {
    throw new Error(`Image exceeds the ${Math.round(MAX_IMAGE_UPLOAD_BYTES / (1024 * 1024))} MB limit.`);
  }
  if (!looksLikeImage(input.buffer)) {
    throw new Error('The file content is not a valid image (content verification failed).');
  }
}

export function normaliseImageMime(mimeType?: string | null): string {
  const mime = (mimeType ?? '').toLowerCase().split(';')[0].trim();
  if (mime === 'image/jpg') return 'image/jpeg';
  if (IMAGE_MIME_ALLOWLIST.has(mime)) return mime;
  return 'application/octet-stream';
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
