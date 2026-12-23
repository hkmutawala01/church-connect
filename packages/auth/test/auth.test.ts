import { describe, it, expect } from 'vitest';
import { hashPassword, verifyPassword, generateOpaqueToken, hashToken } from '../src/password';
import { signAccessToken, verifyAccessToken } from '../src/tokens';

describe('password hashing', () => {
  it('hashes and verifies a password', async () => {
    const hash = await hashPassword('Demo!1234');
    expect(hash.startsWith('scrypt$')).toBe(true);
    expect(await verifyPassword('Demo!1234', hash)).toBe(true);
    expect(await verifyPassword('wrong-password', hash)).toBe(false);
  });

  it('produces unique salts', async () => {
    const a = await hashPassword('Demo!1234');
    const b = await hashPassword('Demo!1234');
    expect(a).not.toBe(b);
  });

  it('rejects malformed stored hashes', async () => {
    expect(await verifyPassword('x', 'not-a-hash')).toBe(false);
  });
});

describe('tokens', () => {
  const secret = 'test-secret-test-secret-test-secret!';

  it('round-trips access tokens', async () => {
    const { token } = await signAccessToken({ sub: 'u1', email: 'a@b.c', name: 'A' }, secret);
    const claims = await verifyAccessToken(token, secret);
    expect(claims.sub).toBe('u1');
    expect(claims.typ).toBe('access');
  });

  it('carries tenant and platform claims', async () => {
    const { token } = await signAccessToken(
      { sub: 'u1', email: 'a@b.c', name: 'A', tenantId: 't1', platform: 'on' },
      secret,
    );
    const claims = await verifyAccessToken(token, secret);
    expect(claims.tenantId).toBe('t1');
    expect(claims.platform).toBe('on');
  });

  it('rejects tokens signed with another secret', async () => {
    const { token } = await signAccessToken({ sub: 'u1', email: 'a@b.c', name: 'A' }, secret);
    await expect(verifyAccessToken(token, 'other-secret-other-secret-other!')).rejects.toThrow();
  });

  it('generates opaque tokens whose hash differs from the token', () => {
    const t = generateOpaqueToken();
    expect(t.length).toBeGreaterThan(30);
    expect(hashToken(t)).not.toBe(t);
    expect(hashToken(t)).toBe(hashToken(t));
  });
});
