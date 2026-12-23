import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * RFC 6238 TOTP (Time-based One-Time Password) with RFC 4648 base32, plus
 * single-use backup codes for account recovery. No third-party dependency:
 * the algorithm is small, well-specified and fully testable against the RFC
 * vectors, and keeping it in-house avoids supply-chain surface on the
 * authentication path.
 *
 * Secrets are stored ENCRYPTED (AES-256-GCM, see encryption.ts) — a database
 * dump alone must not be enough to mint codes for an account.
 */

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const BACKUP_CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'; // no 0/O/1/I — transposition-safe

export const TOTP_STEP_SECONDS = 30;
export const TOTP_DIGITS = 6;
/** Accepted clock drift: one step before/after "now". */
export const TOTP_WINDOW = 1;

// ── Base32 (RFC 4648) ─────────────────────────────────────────────────────

export function base32Encode(buffer: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function base32Decode(encoded: string): Buffer {
  const clean = encoded.replace(/=+$/, '').replace(/\s+/g, '').toUpperCase();
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const char of clean) {
    const idx = BASE32_ALPHABET.indexOf(char);
    if (idx === -1) throw new Error(`Invalid base32 character: ${char}`);
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

// ── TOTP core ──────────────────────────────────────────────────────────────

/** Generates a fresh 160-bit (20-byte) secret, base32-encoded. */
export function generateTotpSecret(): string {
  return base32Encode(randomBytes(20));
}

function hotp(secret: Buffer, counter: number, digits: number): string {
  // Counter as big-endian 8 bytes.
  const buf = Buffer.alloc(8);
  buf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  buf.writeUInt32BE(counter % 0x100000000, 4);
  const digest = createHmac('sha1', secret).update(buf).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary =
    ((digest[offset] & 0x7f) << 24) |
    (digest[offset + 1] << 16) |
    (digest[offset + 2] << 8) |
    digest[offset + 3];
  return binary.toString().padStart(digits, '0').slice(-digits);
}

/** The code an authenticator app shows right now (exposed for tests). */
export function currentTotpCode(secret: string, at: Date = new Date()): string {
  const counter = Math.floor(at.getTime() / 1000 / TOTP_STEP_SECONDS);
  return hotp(base32Decode(secret), counter, TOTP_DIGITS);
}

/**
 * Verifies a code against the secret with a ±1-step window. Constant-time
 * comparison — never returns early on a prefix mismatch.
 */
export function verifyTotp(
  secret: string,
  code: string,
  at: Date = new Date(),
  window: number = TOTP_WINDOW,
): boolean {
  return verifyTotpStep(secret, code, at, window) !== null;
}

/**
 * Verifies and returns the MATCHED TIMESTEP (audit round 3, M2) so callers
 * can reject replays: a code matching a step that was already accepted must
 * not be accepted again within its validity window. Returns null on failure.
 */
export function verifyTotpStep(
  secret: string,
  code: string,
  at: Date = new Date(),
  window: number = TOTP_WINDOW,
): number | null {
  const normalized = code.replace(/\s+/g, '').trim();
  if (!/^\d{6,8}$/.test(normalized)) return null;
  const key = base32Decode(secret);
  const counter = Math.floor(at.getTime() / 1000 / TOTP_STEP_SECONDS);
  for (let drift = -window; drift <= window; drift++) {
    const expected = hotp(key, counter + drift, normalized.length);
    if (timingSafeEqual(Buffer.from(expected), Buffer.from(normalized))) return counter + drift;
  }
  return null;
}

/** otpauth:// provisioning URI (render as a QR code in authenticator apps). */
export function totpProvisioningUri(secret: string, account: string, issuer: string): string {
  const label = encodeURIComponent(`${issuer}:${account}`);
  const params = new URLSearchParams({
    secret,
    issuer,
    algorithm: 'SHA1',
    digits: String(TOTP_DIGITS),
    period: String(TOTP_STEP_SECONDS),
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}

// ── Backup codes ───────────────────────────────────────────────────────────

/** 10 single-use recovery codes, format XXXX-XXXX (transposition-safe). */
export function generateBackupCodes(count = 10): string[] {
  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    const bytes = randomBytes(8);
    let code = '';
    for (let j = 0; j < 8; j++) {
      code += BACKUP_CODE_ALPHABET[bytes[j] % BACKUP_CODE_ALPHABET.length];
      if (j === 3) code += '-';
    }
    codes.push(code);
  }
  return codes;
}

/** Normalizes a user-entered backup code (case, whitespace, dashes) then hashes. */
export function normalizeBackupCode(code: string): string {
  return code.replace(/[\s-]+/g, '').trim().toUpperCase();
}

/** sha256 of the normalized code — only the hash is stored. */
export function hashBackupCode(code: string): string {
  return createHash('sha256').update(normalizeBackupCode(code)).digest('hex');
}
