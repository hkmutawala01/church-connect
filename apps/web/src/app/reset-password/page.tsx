'use client';

import { Suspense, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { CheckCircle2, Loader2, XCircle } from 'lucide-react';
import { Button, Card, FormField, Input } from '@church-connect/ui';
import { browserApi } from '@/lib/api';

function ResetPasswordInner() {
  const api = useMemo(() => browserApi(), []);
  const router = useRouter();
  const params = useSearchParams();
  const [newPassword, setNewPassword] = useState('');
  const [state, setState] = useState<'form' | 'busy' | 'done' | 'failed'>('form');
  const [message, setMessage] = useState('');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const token = params.get('token');
    if (!token) {
      setState('failed');
      setMessage('This link is missing its token — open the link from your email in full.');
      return;
    }
    setState('busy');
    try {
      await api.auth.resetPassword({ token, newPassword });
      setState('done');
      setTimeout(() => router.push('/login'), 1500);
    } catch (err) {
      setState('failed');
      setMessage(err instanceof Error ? err.message : 'Reset failed.');
    }
  }

  return (
    <Card className="p-8 max-w-md w-full">
      <h1 className="font-heading text-xl font-semibold">Choose a new password</h1>
      {state === 'done' && <CheckCircle2 className="mt-4 h-10 w-10 text-green-600" />}
      {state === 'failed' && <XCircle className="mt-4 h-10 w-10 text-red-600" />}
      {state === 'done' ? (
        <p className="mt-2 text-sm text-[var(--cc-text-muted)]">Password updated — every session was signed out. Redirecting to sign in…</p>
      ) : state === 'failed' ? (
        <p className="mt-2 text-sm text-[var(--cc-text-muted)]">{message}</p>
      ) : (
        <form onSubmit={submit} className="mt-6 space-y-4">
          <FormField label="New password (min 10 characters)" htmlFor="newPassword">
            <Input id="newPassword" type="password" required minLength={10} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
          </FormField>
          <Button type="submit" disabled={state === 'busy' || newPassword.length < 10}>
            {state === 'busy' ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Set new password'}
          </Button>
        </form>
      )}
      <Link href="/login" className="mt-4 inline-block text-sm text-[var(--cc-primary)] underline">Back to sign in</Link>
    </Card>
  );
}

export default function ResetPasswordPage() {
  return (
    <main className="flex min-h-[60vh] items-center justify-center p-6">
      <Suspense fallback={null}>
        <ResetPasswordInner />
      </Suspense>
    </main>
  );
}
