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
  const cookieHeader = [ACCESS_COOKIE, REFRESH_COOKIE]
    .map((name) => {
      const value = jar.get(name)?.value;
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
