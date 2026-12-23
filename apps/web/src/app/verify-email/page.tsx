'use client';

import { Suspense, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { CheckCircle2, Loader2, XCircle } from 'lucide-react';
import { Card } from '@church-connect/ui';
import { browserApi } from '@/lib/api';

/**
 * Email verification landing (audit round 3, H6): the link from a
 * registration email lands here with ?token=…; verification completes and
 * the user is sent to sign in.
 */
function VerifyEmailInner() {
  const router = useRouter();
  const [state, setState] = useState<'working' | 'done' | 'failed'>('working');
  const [message, setMessage] = useState<string>('Verifying your email address…');

  useEffect(() => {
    const api = browserApi();
    const token = new URLSearchParams(window.location.search).get('token');
    if (!token) {
      setState('failed');
      setMessage('No verification token in this link. Open the link from your registration email.');
      return;
    }
    api.auth
      .verifyEmail(token)
      .then(() => {
        setState('done');
        setTimeout(() => router.push('/login?registered=1'), 1500);
      })
      .catch((err: unknown) => {
        setState('failed');
        setMessage(err instanceof Error ? err.message : 'Verification failed.');
      });
  }, [router]);

  return (
    <Card className="p-8 max-w-md w-full text-center">
      {state === 'working' && <Loader2 className="mx-auto h-8 w-8 animate-spin text-[var(--cc-primary)]" />}
      {state === 'done' && <CheckCircle2 className="mx-auto h-10 w-10 text-green-600" />}
      {state === 'failed' && <XCircle className="mx-auto h-10 w-10 text-red-600" />}
      <h1 className="mt-4 font-heading text-xl font-semibold">
        {state === 'done' ? 'Email verified' : state === 'failed' ? 'Could not verify' : 'One moment…'}
      </h1>
      <p className="mt-2 text-sm text-[var(--cc-text-muted)]">{message}</p>
      <Link href="/login" className="mt-4 inline-block text-sm text-[var(--cc-primary)] underline">
        Go to sign in
      </Link>
    </Card>
  );
}

export default function VerifyEmailPage() {
  return (
    <main className="flex min-h-[60vh] items-center justify-center p-6">
      <Suspense fallback={null}>
        <VerifyEmailInner />
      </Suspense>
    </main>
  );
}
