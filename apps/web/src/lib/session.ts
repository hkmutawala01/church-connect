import type { AuthSession } from '@church-connect/types';
import { serverApi } from './server-api';

/**
 * Resolves the verified session for server components. Returns null when
 * unauthenticated — layouts then redirect. All permission decisions come
 * from the API (never from client-side state).
 */
export async function getServerSession(): Promise<AuthSession | null> {
  try {
    const api = await serverApi();
    return await api.auth.me();
  } catch {
    return null;
  }
}
