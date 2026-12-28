/**
 * Client-side API access (browser + React Native safe — no server imports).
 * Browser components call the same origin; Next rewrites proxy /api/v1 to
 * the NestJS service, so cookies flow automatically.
 */
import { createApiClient, type ApiClient } from '@church-connect/api-client';

export const API_INTERNAL_URL = process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:4000/v1';

/**
 * H22 (audit round 4): the web session no longer dies at access-token
 * expiry (30 min). One automatic refresh attempt on a 401, then the
 * original request is replayed; auth endpoints never loop.
 */
let refreshing: Promise<boolean> | null = null;
async function fetchWithSessionRefresh(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const first = await fetch(input, init);
  if (first.status !== 401 || String(input).includes('/auth/')) return first;
  refreshing ??= fetch('/api/v1/auth/refresh', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  })
    .then((res) => res.ok)
    .catch(() => false)
    .finally(() => {
      refreshing = null;
    });
  const ok = await refreshing;
  if (!ok) return first;
  return fetch(input, init);
}

export function browserApi(): ApiClient {
  return createApiClient({ baseUrl: '/api/v1', fetchImpl: fetchWithSessionRefresh });
}
