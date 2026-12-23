/**
 * Client-side API access (browser + React Native safe — no server imports).
 * Browser components call the same origin; Next rewrites proxy /api/v1 to
 * the NestJS service, so cookies flow automatically.
 */
import { createApiClient, type ApiClient } from '@church-connect/api-client';

export const API_INTERNAL_URL = process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:4000/v1';

export function browserApi(): ApiClient {
  return createApiClient({ baseUrl: '/api/v1' });
}
