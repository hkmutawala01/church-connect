'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Loader2 } from 'lucide-react';
import { Button, Card, FormField, Input } from '@church-connect/ui';
import { browserApi } from '@/lib/api';

export function RegisterForm() {
  const router = useRouter();
  const api = useMemo(() => browserApi(), []);
  const [form, setForm] = useState({ firstName: '', lastName: '', email: '', phone: '', password: '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function update(field: keyof typeof form) {
    return (e: React.ChangeEvent<HTMLInputElement>) =>
      setForm((prev) => ({ ...prev, [field]: e.target.value }));
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const result = await api.auth.register({
        email: form.email,
        password: form.password,
        firstName: form.firstName,
        lastName: form.lastName,
        ...(form.phone ? { phone: form.phone } : {}),
      });
      // Audit round 3, H6: accounts start unverified. Dev/demo returns the
      // token directly (no mailer) — verify now and land on sign-in.
      // Production delivers the link by email.
      if (result.verification?.token) {
        await api.auth.verifyEmail(result.verification.token);
        router.push('/login?registered=1');
      } else {
        router.push('/login?verify=1');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="p-8 max-w-md w-full">
      <h1 className="font-heading text-xl font-semibold">Create your account</h1>
      <p className="mt-1 text-sm text-[var(--cc-text-muted)]">
        Your church will link your account to your member record.
      </p>
      <form onSubmit={handleSubmit} className="mt-6 space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <FormField label="First name" htmlFor="firstName">
            <Input id="firstName" required value={form.firstName} onChange={update('firstName')} />
          </FormField>
          <FormField label="Last name" htmlFor="lastName">
            <Input id="lastName" required value={form.lastName} onChange={update('lastName')} />
          </FormField>
        </div>
        <FormField label="Email" htmlFor="email">
          <Input id="email" type="email" required value={form.email} onChange={update('email')} />
        </FormField>
        <FormField label="Phone (optional)" htmlFor="phone">
          <Input id="phone" placeholder="+2547XXXXXXXX" value={form.phone} onChange={update('phone')} />
        </FormField>
        <FormField label="Password" htmlFor="password" hint="At least 8 characters with a letter and a number.">
          <Input id="password" type="password" required value={form.password} onChange={update('password')} />
        </FormField>
        {error ? <p className="text-sm text-[var(--cc-danger)]">{error}</p> : null}
        <Button type="submit" block disabled={busy}>
          {busy ? <Loader2 size={16} className="animate-spin" /> : null}
          {busy ? 'Creating…' : 'Create account'}
        </Button>
      </form>
      <p className="mt-4 text-center text-sm text-[var(--cc-text-muted)]">
        Already registered?{' '}
        <Link href="/login" className="font-medium text-brand hover:underline">
          Sign in
        </Link>
      </p>
    </Card>
  );
}
