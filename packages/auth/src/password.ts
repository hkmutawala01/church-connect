import { randomBytes, scrypt as scryptCb, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCb) as (
  password: string,
  salt: Buffer,
  keylen: number,
  options: { N: number; r: number; p: number; maxmem: number },
) => Promise<Buffer>;

/**
 * Password hashing with scrypt (built into Node's crypto — no native addon).
 *
 * Stored format: `scrypt$N$r$p$<salt base64>$<hash base64>`
 * Parameters: N=2^17 (131072), r=8, p=1 — the OWASP-recommended work
 * factor for scrypt (audit round 3, M3; previously N=2^14). 32-byte random
 * salt, 64-byte derived key. The parameters travel with every stored hash,
 * so hashes created with the older N=16384 still verify; they are upgraded
 * transparently on the next password set/change/reset.
 */
const N = 131072;
const r = 8;
const p = 1;
const KEY_LEN = 64;
const SALT_LEN = 32;
/** 128·N·r = 128 MiB of memory at N=2^17 — allow headroom. */
const MAXMEM = 256 * 1024 * 1024;

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_LEN);
  const key = await scrypt(password, salt, KEY_LEN, { N, r, p, maxmem: MAXMEM });
  return `scrypt$${N}$${r}$${p}$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, nStr, rStr, pStr, saltB64, hashB64] = parts;
  const salt = Buffer.from(saltB64, 'base64');
  const expected = Buffer.from(hashB64, 'base64');
  const derived = await scrypt(password, salt, expected.length, {
    N: Number(nStr),
    r: Number(rStr),
    p: Number(pStr),
    maxmem: MAXMEM,
  });
  return derived.length === expected.length && timingSafeEqual(derived, expected);
}

/** Random opaque token (refresh tokens, invitation tokens). */
export function generateOpaqueToken(bytes = 48): string {
  return randomBytes(bytes).toString('base64url');
}

/** Refresh tokens are stored hashed — only the hash ever touches the database. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
