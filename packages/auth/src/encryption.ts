import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync } from 'node:crypto';

/**
 * Content encryption for confidential records (pastoral notes, safeguarding
 * descriptions, TOTP secrets). AES-256-GCM with a 32-byte key; the payload
 * stores base64(iv | authTag | ciphertext). Row-level security protects
 * rows — this protects the content itself, even from a database dump.
 *
 * M10 (audit 1): key versioning + rotation. Payloads written while
 * ENCRYPTION_KEY_V2 is set carry a `v2:` prefix and are sealed with a
 * stronger KDF (scrypt) for non-hex passphrases; everything written
 * before rotation (no prefix) keeps decrypting with the primary key.
 * Deploy ENCRYPTION_KEY_V2 before writes, then use the database
 * rotate-encryption-key script to re-wrap existing v1 rows in batches. Do
 * NOT remove a key while payloads that need it remain — decryption names
 * the missing key.
 */

/** Key derivation for ORIGINAL payloads (single SHA-256 — kept so existing
 * ciphertext stays readable; not used for new formats). */
function deriveKeyV1(keyHex: string): Buffer {
  if (/^[0-9a-f]{64}$/i.test(keyHex)) return Buffer.from(keyHex, 'hex');
  return createHash('sha256').update(keyHex).digest();
}

/** Key derivation for v2 payloads — memory-hard scrypt for passphrases. */
function deriveKeyV2(keyHex: string): Buffer {
  if (/^[0-9a-f]{64}$/i.test(keyHex)) return Buffer.from(keyHex, 'hex');
  return scryptSync(keyHex, 'church-connect-key-v2', 32, {
    N: 16384,
    r: 8,
    p: 1,
    maxmem: 64 * 1024 * 1024,
  });
}

const V2_PREFIX = 'v2:';

function rotatedKey(): string | null {
  return process.env.ENCRYPTION_KEY_V2 ?? null;
}

function seal(plaintext: string, key: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return Buffer.concat([iv, authTag, encrypted]).toString('base64');
}

function open(payload: string, key: Buffer): string {
  const raw = Buffer.from(payload, 'base64');
  const iv = raw.subarray(0, 12);
  const authTag = raw.subarray(12, 28);
  const ciphertext = raw.subarray(28);
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}

export function encryptContent(plaintext: string, keyHex: string): string {
  const rotated = rotatedKey();
  if (rotated) return V2_PREFIX + seal(plaintext, deriveKeyV2(rotated));
  return seal(plaintext, deriveKeyV1(keyHex));
}

export function decryptContent(payload: string, keyHex: string): string {
  if (payload.startsWith(V2_PREFIX)) {
    const rotated = rotatedKey();
    if (!rotated) {
      throw new Error(
        'This record was encrypted with a rotated key (v2) — set ENCRYPTION_KEY_V2 to decrypt it.',
      );
    }
    return open(payload.slice(V2_PREFIX.length), deriveKeyV2(rotated));
  }
  return open(payload, deriveKeyV1(keyHex));
}

/** Development default key (documented; production must set ENCRYPTION_KEY). */
export const DEVELOPMENT_ENCRYPTION_KEY = createHash('sha256')
  .update('church-connect-development-encryption-key')
  .digest('hex');
