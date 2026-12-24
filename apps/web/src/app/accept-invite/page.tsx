'use client';

import { Suspense, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { CheckCircle2, Loader2, XCircle } from 'lucide-react';
import { Button, Card, FormField, Input } from '@church-connect/ui';
import { browserApi } from '@/lib/api';

/**
 * Staff invitation acceptance (audit round 3 C8 / round 4 N4): the invitee
 * sets a password (new account) or proves account ownership with their
 * current password (existing account — which then lands on sign-in, no
 * session handed out on this page).
 */
function AcceptInviteInner() {
  const api = useMemo(() => browserApi(), []);
  const params = useSearchParams();
  const [form, setForm] = useState({ password: '', firstName: '', lastName: '' });
  const [state, setState] = useState<'form' | 'busy' | 'done' | 'linked' | 'failed'>('form');
  const [message, setMessage] = useState('');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const token = params.get('token');
    if (!token) {
      setState('failed');
      setMessage('This link is missing its token — open the link from your invitation email in full.');
      return;
    }
    setState('busy');
    try {
      const raw = await fetch('/api/v1/staff/accept-invite', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password: form.password, firstName: form.firstName.trim(), lastName: form.lastName.trim() }),
      });
      const body = await raw.json().catch(() => ({}));
      if (!raw.ok) throw new Error(body?.message ?? 'This invitation is invalid or expired.');
      if (body.mustSignIn) {
        setState('linked');
        setMessage('Your account was linked to the church — sign in with your usual password to continue.');
      } else {
        setState('done');
        setMessage('Welcome aboard — you are signed in to your church.');
      }
    } catch (err) {
      setState('failed');
      setMessage(err instanceof Error ? err.message : 'Accepting the invitation failed.');
    }
  }

  return (
    <main className="flex min-h-[60vh] items-center justify-center p-6">
      <Card className="p-8 max-w-md w-full">
        <h1 className="font-heading text-xl font-semibold">Accept your invitation</h1>
        {state === 'done' && <CheckCircle2 className="mt-4 h-10 w-10 text-green-600" />}
        {state === 'failed' && <XCircle className="mt-4 h-10 w-10 text-red-600" />}
        {state === 'form' || state === 'busy' ? (
          <form onSubmit={submit} className="mt-6 space-y-4">
            <p className="text-sm text-[var(--cc-text-muted)]">
              New to Church Connect: this becomes your password. Already have an account with this email:
              confirm that account&apos;s password to link it.
            </p>
            <FormField label="First name" htmlFor="firstName">
              <Input id="firstName" required value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} />
            </FormField>
            <FormField label="Last name" htmlFor="lastName">
              <Input id="lastName" required value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} />
            </FormField>
            <FormField label="Password (min 10 characters)" htmlFor="password">
              <Input id="password" type="password" required minLength={10} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
            </FormField>
            <Button type="submit" disabled={state === 'busy'}>
              {state === 'busy' ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Join the team'}
            </Button>
          </form>
        ) : (
          <p className="mt-2 text-sm text-[var(--cc-text-muted)]">{message}</p>
        )}
        {state !== 'form' && state !== 'busy' && (
          <Link href="/login" className="mt-4 inline-block text-sm text-[var(--cc-primary)] underline">Go to sign in</Link>
        )}
      </Card>
    </main>
  );
}

export default function AcceptInvitePage() {
  return (
    <Suspense fallback={null}>
      <AcceptInviteInner />
    </Suspense>
  );
}
