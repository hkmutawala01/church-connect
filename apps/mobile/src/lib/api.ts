/**
 * API access for the member app.
 *
 * - Base URL comes from app.json `extra.apiBaseUrl` (overridable for dev
 *   servers via `expo start`); release builds point at the platform API.
 * - The access token lives in Expo SecureStore (never AsyncStorage) and is
 *   attached as a Bearer header; refresh tokens rotate through onTokens.
 */
import Constants from 'expo-constants';
import { createApiClient, type ApiClient } from '@church-connect/api-client';
import { getToken, onTokenChanged } from './secure';

const apiBaseUrl =
  (Constants.expoConfig?.extra as { apiBaseUrl?: string } | undefined)?.apiBaseUrl ??
  'http://127.0.0.1:4000/v1';

export const API_BASE_URL = apiBaseUrl;

let cachedAccessToken: string | null = null;

export function createMobileApi(): ApiClient {
  return createApiClient({
    baseUrl: apiBaseUrl,
    getAccessToken: () => cachedAccessToken,
    onTokens: async (tokens) => {
      cachedAccessToken = tokens.accessToken;
      await onTokenChanged(tokens.accessToken, tokens.refreshToken);
    },
  });
}

/** Prime the in-memory token from SecureStore at cold start. */
export async function primeToken(): Promise<void> {
  cachedAccessToken = await getToken();
}
