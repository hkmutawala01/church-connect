/**
 * Secure token storage. Access + refresh tokens are encrypted at rest by the
 * operating system keychain/keystore via expo-secure-store. Nothing here ever
 * logs token values.
 */
import * as SecureStore from 'expo-secure-store';

const ACCESS_KEY = 'cc.access';
const REFRESH_KEY = 'cc.refresh';
const SESSION_KEY = 'cc.session';

export interface StoredSession {
  userId: string;
  userName: string;
  email: string;
  tenantId: string | null;
  tenantSlug: string | null;
  tenantName: string | null;
  primaryColor: string | null;
  accentColor: string | null;
}

export async function getToken(): Promise<string | null> {
  return SecureStore.getItemAsync(ACCESS_KEY);
}

export async function getRefreshToken(): Promise<string | null> {
  return SecureStore.getItemAsync(REFRESH_KEY);
}

export async function onTokenChanged(accessToken: string, refreshToken: string): Promise<void> {
  await SecureStore.setItemAsync(ACCESS_KEY, accessToken);
  if (refreshToken) await SecureStore.setItemAsync(REFRESH_KEY, refreshToken);
}

export async function getStoredSession(): Promise<StoredSession | null> {
  const raw = await SecureStore.getItemAsync(SESSION_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as StoredSession;
  } catch {
    return null;
  }
}

export async function storeSession(session: StoredSession): Promise<void> {
  await SecureStore.setItemAsync(SESSION_KEY, JSON.stringify(session));
}

/** Secure logout: wipe every secret from the device. */
export async function clearAll(): Promise<void> {
  await SecureStore.deleteItemAsync(ACCESS_KEY);
  await SecureStore.deleteItemAsync(REFRESH_KEY);
  await SecureStore.deleteItemAsync(SESSION_KEY);
}
