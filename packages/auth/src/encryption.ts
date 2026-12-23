import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

/**
 * Content encryption for confidential records (pastoral notes, safeguarding
 * descriptions). AES-256-GCM with a 32-byte key; the payload stores
 * base64(iv | authTag | ciphertext). Row-level security protects rows —
 * this protects the content itself, even from a database dump.
 */

function deriveKey(keyHex: string): Buffer {
  if (/^[0-9a-f]{64}$/i.test(keyHex)) return Buffer.from(keyHex, 'hex');
  // Non-hex secrets (e.g. shared passphrases) are derived to 32 bytes.
  return createHash('sha256').update(keyHex).digest();
}

export function encryptContent(plaintext: string, keyHex: string): string {
  const key = deriveKey(keyHex);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return Buffer.concat([iv, authTag, encrypted]).toString('base64');
}

export function decryptContent(payload: string, keyHex: string): string {
  const key = deriveKey(keyHex);
  const raw = Buffer.from(payload, 'base64');
  const iv = raw.subarray(0, 12);
  const authTag = raw.subarray(12, 28);
  const ciphertext = raw.subarray(28);
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}

/** Development default key (documented; production must set ENCRYPTION_KEY). */
export const DEVELOPMENT_ENCRYPTION_KEY = createHash('sha256')
  .update('church-connect-development-encryption-key')
  .digest('hex');
