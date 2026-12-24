/**
 * Session context — sign in, choose your church, stay signed in securely.
 *
 * Flow (matches the product spec's member app screens 02–05):
 *   welcome → login/register → church selection (if multiple memberships) → app.
 *
 * Tokens live in SecureStore; the access token is refreshed at cold start.
 */
import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type { ApiClient } from '@church-connect/api-client';
import { createMobileApi, primeToken } from './api';
import { cacheClearAll } from './offline';
import { registerForPush, resetPushRegistration } from './push';
import {
  clearAll,
  getRefreshToken,
  getStoredSession,
  storeSession,
  type StoredSession,
} from './secure';

type AuthStatus = 'loading' | 'signedOut' | 'needsChurch' | 'ready';

/** signIn() result: a routing decision or the MFA challenge to continue with. */
export type SignInOutcome = 'needsChurch' | 'ready' | { mfaToken: string };

interface AuthContextValue {
  status: AuthStatus;
  session: StoredSession | null;
  api: ApiClient;
  /** A { mfaToken } result means the password was accepted and the code is next. */
  signIn: (email: string, password: string) => Promise<SignInOutcome>;
  /** Second factor: exchanges the login() challenge for a session. */
  completeMfa: (mfaToken: string, code: string) => Promise<'needsChurch' | 'ready'>;
  register: (input: { email: string; password: string; firstName: string; lastName: string; phone?: string }) => Promise<'needsChurch' | 'verifyEmail'>;
  selectChurch: (tenantId: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [session, setSession] = useState<StoredSession | null>(null);
  const api = useMemo(() => createMobileApi(), []);

  // Signed in: register this device for push notifications (best-effort —
  // permission denial or a missing EAS project never blocks the session).
  useEffect(() => {
    if (status === 'ready' && session) {
      void registerForPush(api);
    }
  }, [status, session, api]);

  // Cold start: restore the session by refreshing the token.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      await primeToken();
      const stored = await getStoredSession();
      const refresh = await getRefreshToken();
      if (!stored || !refresh) {
        if (!cancelled) setStatus('signedOut');
        return;
      }
      try {
        const result = await api.auth.refresh(refresh);
        const next: StoredSession = {
          userId: result.user.id,
          userName: result.user.name,
          email: result.user.email,
          tenantId: result.membership?.tenant.id ?? null,
          tenantSlug: result.membership?.tenant.slug ?? null,
          tenantName: result.membership?.tenant.name ?? null,
          primaryColor: stored.primaryColor,
          accentColor: stored.accentColor,
        };
        await storeSession(next);
        if (!cancelled) {
          setSession(next);
          setStatus(next.tenantId ? 'ready' : 'needsChurch');
        }
      } catch (error) {
        const offline =
          error instanceof TypeError ||
          (error instanceof Error && /network|fetch|ENOTFOUND|ECONNREFUSED|timeout/i.test(error.message));
        if (offline) {
          // H23 (audit round 4): launching OFFLINE is not a sign-out — keep
          // the stored session and cached data; the next successful refresh
          // revalidates. Only a definitive auth rejection clears the device.
          if (!cancelled) {
            setSession(stored);
            setStatus(stored?.tenantId ? 'ready' : 'needsChurch');
          }
          return;
        }
        await clearAll();
        if (!cancelled) setStatus('signedOut');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [api]);

  async function persistFromLogin(
    user: { id: string; email: string; name: string },
    memberships: { tenant: { id: string; name: string; slug: string } }[],
  ): Promise<'needsChurch' | 'ready'> {
    // Auto-select when the member belongs to exactly one church.
    if (memberships.length === 1) {
      await api.auth.selectTenant({ tenantId: memberships[0].tenant.id });
    }
    const session = await api.auth.me();
    const next: StoredSession = {
      userId: user.id,
      userName: user.name,
      email: user.email,
      tenantId: session.membership?.tenant.id ?? null,
      tenantSlug: session.membership?.tenant.slug ?? null,
      tenantName: session.membership?.tenant.name ?? null,
      primaryColor: null,
      accentColor: null,
    };
    await storeSession(next);
    setSession(next);
    const nextStatus = next.tenantId ? 'ready' : 'needsChurch';
    setStatus(nextStatus);
    return nextStatus;
  }

  async function signIn(email: string, password: string): Promise<SignInOutcome> {
    const result = await api.auth.login({ email, password });
    if ('mfaRequired' in result) return { mfaToken: result.mfaToken };
    return persistFromLogin(result.user, result.memberships);
  }

  async function completeMfa(mfaToken: string, code: string): Promise<'needsChurch' | 'ready'> {
    const result = await api.auth.mfaVerify({ mfaToken, code });
    return persistFromLogin(result.user, result.memberships);
  }

  async function register(input: { email: string; password: string; firstName: string; lastName: string; phone?: string }): Promise<'needsChurch' | 'verifyEmail'> {
    const result = await api.auth.register(input);
    // Audit round 4, N13: registration no longer returns tokens — the
    // account starts unverified. In dev/demo the API response carries the
    // verification token, so complete it and sign in properly. In production
    // the link arrives by email: route to the sign-in screen with a notice
    // instead of faking a signed-in session.
    if (result.verification?.token) {
      await api.auth.verifyEmail(result.verification.token);
      await signIn(input.email.trim().toLowerCase(), input.password);
      return 'needsChurch';
    }
    return 'verifyEmail';
  }

  async function selectChurch(tenantId: string): Promise<void> {
    await api.auth.selectTenant({ tenantId });
    const session = await api.auth.me();
    const slug = session.membership?.tenant.slug ?? null;
    let primaryColor: string | null = null;
    let accentColor: string | null = null;
    if (slug) {
      // Apply the church's branding for the in-app experience.
      try {
        const info = await api.public.tenant(slug);
        primaryColor = info.branding?.primaryColor ?? null;
        accentColor = info.branding?.accentColor ?? null;
      } catch {
        // branding is cosmetic — continue with platform defaults
      }
    }
    const next: StoredSession = {
      userId: session.user.id,
      userName: session.user.name,
      email: session.user.email,
      tenantId: session.membership?.tenant.id ?? null,
      tenantSlug: slug,
      tenantName: session.membership?.tenant.name ?? null,
      primaryColor,
      accentColor,
    };
    await storeSession(next);
    setSession(next);
    setStatus(next.tenantId ? 'ready' : 'needsChurch');
  }

  async function signOut() {
    try {
      await api.auth.logout();
    } catch {
      // Server-side session may already be gone — local wipe still happens.
    }
    await clearAll();
    // The offline cache holds tenant-scoped content (announcements, events,
    // sermons). On a shared device it must never outlive the session.
    await cacheClearAll().catch(() => undefined);
    resetPushRegistration();
    setSession(null);
    setStatus('signedOut');
  }

  const value = useMemo<AuthContextValue>(
    () => ({ status, session, api, signIn, completeMfa, register, selectChurch, signOut }),
    [status, session, api],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
