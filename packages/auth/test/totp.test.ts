import { describe, it, expect } from 'vitest';
import {
  base32Decode,
  base32Encode,
  currentTotpCode,
  generateBackupCodes,
  generateTotpSecret,
  hashBackupCode,
  normalizeBackupCode,
  totpProvisioningUri,
  verifyTotp,
} from '../src/totp';
import { signAccessToken, signMfaToken, verifyMfaToken } from '../src/tokens';

// RFC 6238 Appendix B test secret (ASCII "12345678901234567890").
const RFC_SECRET = base32Encode(Buffer.from('12345678901234567890'));

describe('base32', () => {
  it('round-trips buffers', () => {
    const data = Buffer.from('TOTP round trip works!');
    expect(base32Decode(base32Encode(data)).toString()).toBe(data.toString());
  });

  it('decodes the RFC test vector correctly', () => {
    expect(base32Decode(RFC_SECRET).toString()).toBe('12345678901234567890');
  });

  it('round-trips odd lengths (padding bits)', () => {
    for (const len of [1, 2, 3, 4, 5, 7, 11, 20]) {
      const data = Buffer.alloc(len, 0xab);
      expect(base32Decode(base32Encode(data)).equals(data)).toBe(true);
    }
  });

  it('rejects invalid characters', () => {
    expect(() => base32Decode('ABC2=')).not.toThrow();
    expect(() => base32Decode('ABC0!')).toThrow(/Invalid base32/);
    expect(() => base32Decode('abc1')).toThrow(/Invalid base32/); // '1' is not in the alphabet even after uppercasing
  });
});

describe('TOTP (RFC 6238 vectors)', () => {
  // Appendix B, SHA-1, truncated to 6 digits (last 6 of the 8-digit values).
  const vectors: Array<[number, string]> = [
    [59, '287082'],
    [1111111109, '081804'],
    [1111111111, '050471'],
    [1234567890, '005924'],
    [2000000000, '279037'],
    [20000000000, '353130'],
  ];

  it.each(vectors)('unix %i → %s', (unix, expected) => {
    expect(currentTotpCode(RFC_SECRET, new Date(unix * 1000))).toBe(expected);
  });

  it('accepts the current code and the neighbouring step (drift window)', () => {
    const now = new Date(2000000000 * 1000);
    expect(verifyTotp(RFC_SECRET, '279037', now)).toBe(true);
    // One step before "now" — accepted thanks to the ±1 window.
    expect(verifyTotp(RFC_SECRET, currentTotpCode(RFC_SECRET, new Date((2000000000 - 30) * 1000)), now)).toBe(true);
    // Two steps before — rejected.
    expect(verifyTotp(RFC_SECRET, currentTotpCode(RFC_SECRET, new Date((2000000000 - 60) * 1000)), now)).toBe(false);
  });

  it('rejects malformed codes and never throws', () => {
    expect(verifyTotp(RFC_SECRET, 'abcdef')).toBe(false);
    expect(verifyTotp(RFC_SECRET, '')).toBe(false);
    expect(verifyTotp(RFC_SECRET, '12')).toBe(false);
    expect(verifyTotp(RFC_SECRET, '1234567890')).toBe(false);
  });

  it('produces 20-byte secrets and distinct codes', () => {
    const secret = generateTotpSecret();
    expect(secret.length).toBe(32); // ceil(160/5)
    expect(base32Decode(secret).length).toBe(20);
    expect(currentTotpCode(secret)).toMatch(/^\d{6}$/);
    expect(currentTotpCode(generateTotpSecret())).toMatch(/^\d{6}$/);
  });

  it('builds a standards-compliant provisioning URI', () => {
    const uri = totpProvisioningUri(RFC_SECRET, 'grace@hkm.example', 'Church Connect');
    expect(uri).toBe(
      'otpauth://totp/Church%20Connect%3Agrace%40hkm.example' +
        `?secret=${RFC_SECRET}&issuer=Church+Connect&algorithm=SHA1&digits=6&period=30`,
    );
  });
});

describe('backup codes', () => {
  it('generates the right shape and count', () => {
    const codes = generateBackupCodes(10);
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    for (const code of codes) {
      expect(code).toMatch(/^[2-9A-HJ-KM-NP-Z]{4}-[2-9A-HJ-KM-NP-Z]{4}$/);
    }
  });

  it('hashes are stable across formatting variants (case, dashes, spaces)', () => {
    const canonical = hashBackupCode('ABCD-2345');
    expect(hashBackupCode('abcd2345')).toBe(canonical);
    expect(hashBackupCode(' ABCD 2345 ')).toBe(canonical);
    expect(hashBackupCode('abcd-2345')).toBe(canonical);
    expect(hashBackupCode('ABCD-2346')).not.toBe(canonical);
  });

  it('normalization strips separators and uppercases', () => {
    expect(normalizeBackupCode(' ab-cd ef ')).toBe('ABCDEF');
  });
});

describe('MFA challenge tokens', () => {
  const secret = 'test-secret-test-secret-test-secret!';

  it('round-trips and rejects other token types', async () => {
    const token = await signMfaToken({ sub: 'u1', email: 'a@b.c' }, secret);
    const claims = await verifyMfaToken(token, secret);
    expect(claims.sub).toBe('u1');
    expect(claims.email).toBe('a@b.c');
    expect(claims.typ).toBe('mfa');

    const access = await signAccessToken({ sub: 'u1', email: 'a@b.c', name: 'A' }, secret);
    await expect(verifyMfaToken(access.token, secret)).rejects.toThrow(/Wrong token type/);
  });

  it('rejects a bad signing secret', async () => {
    const token = await signMfaToken({ sub: 'u1', email: 'a@b.c' }, secret);
    await expect(verifyMfaToken(token, 'another-secret-another-secret-32b!')).rejects.toThrow();
  });
});
