'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { Loader2 } from 'lucide-react';
import { Button, Card, FormField, Input } from '@church-connect/ui';
import { browserApi } from '@/lib/api';

/**
 * Password reset request (audit round 4, N9). The API answer is ALWAYS a
 * generic success — never reveals whether the email has an account.
 * Dev/demo: the response includes the reset token (no mailer), surfaced
 * here as a convenience link. Production: email delivery only.
 */
export default function ForgotPasswordPage() {
  const api = useMemo(() => browserApi(), []);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [devToken, setDevToken] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = (await api.auth.forgotPassword(email.trim().toLowerCase())) as { ok: true; token?: string };
      setDevToken(res.token ?? null);
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send reset link. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-[60vh] items-center justify-center p-6">
      <Card className="p-8 max-w-md w-full">
        <h1 className="font-heading text-xl font-semibold">Reset your password</h1>
        <p className="mt-1 text-sm text-[var(--cc-text-muted)]">
          Enter your email — if an account exists, a reset link is on its way.
        </p>
        {done ? (
          <div className="mt-6 space-y-3">
            <p className="text-sm">Check your email for the reset link.</p>
            {devToken && (
              <Link href={`/reset-password?token=${encodeURIComponent(devToken)}`} className="block text-sm text-[var(--cc-primary)] underline">
                (Dev/demo — open the reset link directly)
              </Link>
            )}
            <Link href="/login" className="block text-sm text-[var(--cc-primary)] underline">Back to sign in</Link>
          </div>
        ) : (
          <form onSubmit={submit} className="mt-6 space-y-4">
            <FormField label="Email" htmlFor="email">
              <Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </FormField>
            {error ? <p role="alert" className="text-sm text-[var(--cc-danger)]">{error}</p> : null}
            <Button type="submit" disabled={busy || !email}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Send reset link'}
            </Button>
            <div className="pt-1">
              <Link href="/login" className="text-sm text-[var(--cc-text-muted)] hover:text-brand transition">
                ← Back to sign in
              </Link>
            </div>
          </form>
        )}
      </Card>
    </main>
  );
}
