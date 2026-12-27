'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { ChevronRight, Church, KeyRound, Loader2 } from 'lucide-react';
import { Button, Card, FormField, Input, Badge } from '@church-connect/ui';
import { browserApi } from '@/lib/api';
import type { AuthSession, LoginResult, MembershipInfo } from '@church-connect/types';

interface DemoAccount {
  email: string;
  name: string;
  isPlatformUser: boolean;
  roles: { name: string; key: string; tenant: string | null }[];
}

export function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const api = useMemo(() => browserApi(), []);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [memberships, setMemberships] = useState<MembershipInfo[] | null>(null);
  const [demoAccounts, setDemoAccounts] = useState<DemoAccount[]>([]);
  /** Set after login() returns an MFA challenge — the second-factor step. */
  const [mfaToken, setMfaToken] = useState<string | null>(null);
  const [code, setCode] = useState('');

  useEffect(() => {
    if (params.get('verify') === '1') {
      setError('Check your email — use the verification link, then sign in.');
    }
  }, [params]);

  useEffect(() => {
    api.public
      .tenants()
      .then(() => fetch('/api/v1/dev/demo-accounts'))
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => data?.items && setDemoAccounts(data.items))
      .catch(() => undefined);
  }, [api]);

  function destinationFor(session: AuthSession): string {
    const next = params.get('next');
    // Audit round 4, H7 + round 5: only SAME-ORIGIN paths — reject
    // protocol-relative ('//evil.com') and backslash tricks ('/\\evil.com'),
    // and ANY control character: browsers strip tab/newline/CR from URLs
    // BEFORE parsing, so '/\t/evil.com' passed the old check but the
    // browser navigated to '//evil.com' — off-site.
    if (
      next &&
      next.startsWith('/') &&
      !next.startsWith('//') &&
      !next.startsWith('/\\') &&
      !next.includes('\\') &&
      !/[\u0000-\u001f\u007f]/.test(next)
    ) {
      return next;
    }
    if (session.user.isPlatformUser && !session.membership) return '/platform';
    const roleKey = session.membership?.role?.key;
    const permissions = session.permissions ?? [];
    if (roleKey === 'church_owner') return '/admin';
    if (permissions.includes('pastoral:read')) return '/pastor';
    if (
      permissions.includes('members:read') ||
      permissions.includes('settings:read') ||
      permissions.includes('attendance:write')
    ) {
      return '/admin';
    }
    return '/login?member=1';
  }

  async function completeLogin(pending: MembershipInfo[]) {
    if (pending.length === 1) {
      const { session } = await api.auth.selectTenant({ tenantId: pending[0].tenant.id });
      router.push(destinationFor(session));
      router.refresh();
      return;
    }
    setMemberships(pending);
  }

  /** Routes a login-family response: MFA challenge, platform user, or done. */
  async function handleLoginResult(result: LoginResult) {
    if ('mfaRequired' in result) {
      setMfaToken(result.mfaToken);
      return;
    }
    if (!result.memberships.length) {
      if (result.user.isPlatformUser) {
        router.push('/platform');
        router.refresh();
      } else {
        setError('This account is not yet a member of any church.');
      }
      return;
    }
    await completeLogin(result.memberships);
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const result = await api.auth.login({ email, password });
      await handleLoginResult(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in failed.');
    } finally {
      setBusy(false);
    }
  }

  async function submitMfa(event: React.FormEvent) {
    event.preventDefault();
    if (!mfaToken) return;
    setError(null);
    setBusy(true);
    try {
      const result = await api.auth.mfaVerify({ mfaToken, code });
      setMfaToken(null);
      await handleLoginResult(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That code did not match.');
    } finally {
      setBusy(false);
    }
  }

  async function pickTenant(tenantId: string) {
    setError(null);
    setBusy(true);
    try {
      const { session } = await api.auth.selectTenant({ tenantId });
      router.push(destinationFor(session));
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not select church.');
      setBusy(false);
    }
  }

  async function useDemo(account: DemoAccount) {
    setEmail(account.email);
    setPassword('Demo!1234');
    setError(null);
    setBusy(true);
    try {
      const result = await api.auth.login({ email: account.email, password: 'Demo!1234' });
      await handleLoginResult(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in failed.');
      setBusy(false);
    }
  }

  if (params.get('member') === '1') {
    return (
      <Card className="p-8 max-w-md w-full text-center">
        <div className="w-12 h-12 mx-auto rounded-full bg-brand/10 text-brand flex items-center justify-center">
          <Church size={22} />
        </div>
        <h1 className="mt-4 font-heading text-xl font-semibold">You are signed in</h1>
        <p className="mt-2 text-sm text-[var(--cc-text-muted)]">
          Member experiences live in the Church Connect mobile app (Android and iOS). Staff
          portals continue below.
        </p>
        <a href="/login" className="mt-5 inline-block text-sm font-medium text-brand hover:underline">
          Back to sign in
        </a>
      </Card>
    );
  }

  if (mfaToken) {
    return (
      <Card className="p-8 max-w-md w-full">
        <div className="flex items-center gap-3">
          <span className="w-10 h-10 rounded-full bg-brand text-accent flex items-center justify-center">
            <KeyRound size={18} />
          </span>
          <div>
            <h1 className="font-heading text-xl font-semibold">Two-factor verification</h1>
            <p className="text-xs text-[var(--cc-text-muted)]">Signed in as {email}</p>
          </div>
        </div>
        <p className="mt-4 text-sm text-[var(--cc-text-muted)]">
          Enter the 6-digit code from your authenticator app, or one of your backup codes.
        </p>
        <form onSubmit={submitMfa} className="mt-5 space-y-4">
          <FormField label="Verification code" htmlFor="mfa-code">
            <Input
              id="mfa-code"
              inputMode="text"
              autoComplete="one-time-code"
              autoFocus
              required
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="123456 or ABCD-2345"
              className="tracking-widest font-mono"
            />
          </FormField>
          {error ? <p className="text-sm text-[var(--cc-danger)]">{error}</p> : null}
          <Button type="submit" block disabled={busy}>
            {busy ? <Loader2 size={16} className="animate-spin" /> : null}
            {busy ? 'Verifying…' : 'Verify and sign in'}
          </Button>
        </form>
        <button
          type="button"
          onClick={() => {
            setMfaToken(null);
            setCode('');
            setError(null);
          }}
          className="mt-4 w-full text-sm text-[var(--cc-text-muted)] hover:text-brand transition"
        >
          ← Use a different account
        </button>
      </Card>
    );
  }

  if (memberships) {
    return (
      <Card className="p-8 max-w-md w-full">
        <h1 className="font-heading text-xl font-semibold">Select your church</h1>
        <p className="mt-1 text-sm text-[var(--cc-text-muted)]">
          Your account belongs to more than one church.
        </p>
        <ul className="mt-5 space-y-2">
          {memberships.map((membership) => (
            <li key={membership.tenant.id}>
              <button
                onClick={() => pickTenant(membership.tenant.id)}
                disabled={busy}
                className="w-full flex items-center justify-between px-4 py-3 rounded-[var(--cc-radius)] border border-[var(--cc-border)] hover:border-brand hover:bg-brand/5 transition text-left disabled:opacity-50"
              >
                <span>
                  <span className="font-medium text-[var(--cc-text)]">{membership.tenant.name}</span>
                  <span className="block text-xs text-[var(--cc-text-muted)]">
                    {membership.role?.name ?? 'Member'}
                  </span>
                </span>
                <ChevronRight size={16} className="text-[var(--cc-text-subtle)]" />
              </button>
            </li>
          ))}
        </ul>
        {error ? <p className="mt-4 text-sm text-[var(--cc-danger)]">{error}</p> : null}
      </Card>
    );
  }

  return (
    <Card className="p-8 max-w-md w-full">
      <div className="flex items-center gap-3">
        <span className="w-10 h-10 rounded-full bg-brand text-accent flex items-center justify-center font-heading font-bold">C</span>
        <div>
          <h1 className="font-heading text-xl font-semibold">Church Connect</h1>
          <p className="text-xs text-[var(--cc-text-muted)]">Sign in to your church workspace</p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="mt-6 space-y-4">
        <FormField label="Email" htmlFor="email">
          <Input
            id="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@church.org"
          />
        </FormField>
        <FormField label="Password" htmlFor="password">
          <Input
            id="password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••"
          />
          <div className="mt-1.5 text-right">
            <Link href="/forgot-password" className="text-xs font-medium text-brand hover:underline">
              Forgot password?
            </Link>
          </div>
        </FormField>
        {error ? <p className="text-sm text-[var(--cc-danger)]">{error}</p> : null}
        <Button type="submit" block disabled={busy}>
          {busy ? <Loader2 size={16} className="animate-spin" /> : null}
          {busy ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>

      <p className="mt-4 text-center text-sm text-[var(--cc-text-muted)]">
        New here?{' '}
        <Link href="/register" className="font-medium text-brand hover:underline">
          Create an account
        </Link>
      </p>

      {demoAccounts.length > 0 ? (
        <div className="mt-6 pt-5 border-t border-[var(--cc-border)]">
          <p className="text-xs font-semibold uppercase tracking-wide text-[var(--cc-text-subtle)]">
            Demo accounts (demo mode)
          </p>
          <div className="mt-3 grid gap-1.5">
            {demoAccounts.slice(0, 9).map((account) => (
              <button
                key={account.email}
                onClick={() => useDemo(account)}
                disabled={busy}
                className="flex items-center justify-between gap-3 px-3 py-2 rounded-[var(--cc-radius-sm)] text-left hover:bg-[var(--cc-surface-muted)] transition disabled:opacity-50"
              >
                <span className="min-w-0">
                  <span className="text-sm font-medium text-[var(--cc-text)] block truncate">
                    {account.name}
                  </span>
                  <span className="text-xs text-[var(--cc-text-muted)] block truncate">
                    {account.email}
                  </span>
                </span>
                <Badge tone={account.isPlatformUser ? 'brand' : 'neutral'}>
                  {account.roles[0]
                    ? account.roles[0].tenant
                      ? `${account.roles[0].name}`
                      : 'Platform'
                    : '—'}
                </Badge>
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </Card>
  );
}
