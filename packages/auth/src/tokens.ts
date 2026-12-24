import { SignJWT, jwtVerify } from 'jose';

/**
 * Access tokens are short-lived HS256 JWTs. The token NEVER authorizes by
 * itself: the API re-verifies tenant membership in the database on every
 * tenant-scoped request. Token claims are a cache of identity, not a source
 * of truth for access decisions.
 */

/** Set when the session was issued after a completed MFA step (N10). */
export interface MfaClaim {
  mfaVerified?: boolean;
}

export interface AccessTokenClaims extends MfaClaim {
  /** User id. */
  sub: string;
  email: string;
  name: string;
  /** Active tenant — only present after the server verified a membership. */
  tenantId?: string;
  /** Set only for platform staff. */
  platform?: 'on';
  /** Session id — links the token to its refresh session. */
  sid?: string;
  typ: 'access';
}

export const ACCESS_TOKEN_TTL_SECONDS = 60 * 30; // 30 minutes
export const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
/** MFA login challenge: short-lived, no session exists until the code passes. */
export const MFA_TOKEN_TTL_SECONDS = 60 * 5; // 5 minutes

/** Cookie names used by the web application. */
export const ACCESS_COOKIE = 'cc_at';
export const REFRESH_COOKIE = 'cc_rt';

function secretKey(secret: string): Uint8Array {
  return new TextEncoder().encode(secret);
}

export async function signAccessToken(
  claims: Omit<AccessTokenClaims, 'typ'>,
  secret: string,
  ttlSeconds = ACCESS_TOKEN_TTL_SECONDS,
): Promise<{ token: string; expiresAt: Date }> {
  const iat = Math.floor(Date.now() / 1000);
  const exp = iat + ttlSeconds;
  const token = await new SignJWT({ ...claims, typ: 'access' })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt(iat)
    .setExpirationTime(exp)
    .setIssuer('church-connect')
    .sign(secretKey(secret));
  return { token, expiresAt: new Date(exp * 1000) };
}

export async function verifyAccessToken(token: string, secret: string): Promise<AccessTokenClaims> {
  const { payload } = await jwtVerify(token, secretKey(secret), { issuer: 'church-connect' });
  if (payload.typ !== 'access') throw new Error('Wrong token type');
  return payload as unknown as AccessTokenClaims;
}

export interface MfaTokenClaims {
  /** User id. */
  sub: string;
  email: string;
  typ: 'mfa';
}

/**
 * Pre-auth MFA challenge: issued by POST /auth/login when the password is
 * correct but TOTP is enabled, and exchanged for a full session by
 * POST /auth/mfa/verify. It grants NOTHING except the right to submit one
 * 6-digit code — no tenant claim, no session, 5-minute expiry.
 */
export async function signMfaToken(
  claims: Omit<MfaTokenClaims, 'typ'>,
  secret: string,
  ttlSeconds = MFA_TOKEN_TTL_SECONDS,
): Promise<string> {
  const iat = Math.floor(Date.now() / 1000);
  return new SignJWT({ ...claims, typ: 'mfa' })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt(iat)
    .setExpirationTime(iat + ttlSeconds)
    .setIssuer('church-connect')
    .sign(secretKey(secret));
}

export async function verifyMfaToken(token: string, secret: string): Promise<MfaTokenClaims> {
  const { payload } = await jwtVerify(token, secretKey(secret), { issuer: 'church-connect' });
  if (payload.typ !== 'mfa') throw new Error('Wrong token type');
  return payload as unknown as MfaTokenClaims;
}

export interface RefreshTokenInfo {
  userId: string;
  tokenId: string;
}

/** Refresh tokens are opaque; this packs user+session id for storage hashing. */
export function refreshCookieOptions(isProduction: boolean, maxAgeMs = REFRESH_TOKEN_TTL_MS) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: isProduction,
    path: '/',
    // Express res.cookie expects MILLISECONDS.
    maxAge: maxAgeMs,
  };
}

export function accessCookieOptions(isProduction: boolean, ttlSeconds = ACCESS_TOKEN_TTL_SECONDS) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: isProduction,
    path: '/',
    // Express res.cookie expects MILLISECONDS.
    maxAge: ttlSeconds * 1000,
  };
}
