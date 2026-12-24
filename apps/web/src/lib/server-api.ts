/**
 * Server-side API access with cookie forwarding.
 *
 * Server components talk to the NestJS API directly (same machine), passing
 * the caller's session cookie through for verification.
 */
import { cookies } from 'next/headers';
import { createApiClient, type ApiClient } from '@church-connect/api-client';
import { ACCESS_COOKIE, REFRESH_COOKIE } from '@church-connect/auth';
import { API_INTERNAL_URL } from './api';

export async function serverApi(): Promise<ApiClient> {
  const jar = await cookies();
  const refreshToken = jar.get(REFRESH_COOKIE)?.value;
  let accessToken = jar.get(ACCESS_COOKIE)?.value;
  const expiresSoon = (() => {
    if (!accessToken) return true;
    try {
      const payload = JSON.parse(Buffer.from(accessToken.split('.')[1] ?? '', 'base64url').toString('utf8')) as { exp?: number };
      return !payload.exp || payload.exp < Math.floor(Date.now() / 1000) + 5 * 60;
    } catch {
      return true;
    }
  })();
  if (refreshToken && expiresSoon) {
    try {
      const response = await fetch(`${API_INTERNAL_URL.replace(/\/+$/, '')}/auth/refresh-access`, {
        method: 'POST',
        headers: { cookie: `${REFRESH_COOKIE}=${refreshToken}`, 'content-type': 'application/json' },
        body: '{}',
        cache: 'no-store',
      });
      if (response.ok) {
        const refreshed = await response.json() as { accessToken?: string };
        if (refreshed.accessToken) accessToken = refreshed.accessToken;
      }
    } catch {
      // The API request below will return the normal authenticated error if
      // refresh is unavailable; never replace the refresh token in SSR.
    }
  }
  const cookieHeader = [ACCESS_COOKIE, REFRESH_COOKIE]
    .map((name) => {
      const value = name === ACCESS_COOKIE ? accessToken : refreshToken;
      return value ? `${name}=${value}` : null;
    })
    .filter(Boolean)
    .join('; ');

  return createApiClient({
    baseUrl: API_INTERNAL_URL,
    headers: cookieHeader ? { cookie: cookieHeader } : {},
    fetchImpl: (input, init) => fetch(input, { ...init, cache: 'no-store' }),
  });
}
