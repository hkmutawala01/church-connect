'use client';

import { useState } from 'react';
import { CheckCircle2, Loader2 } from 'lucide-react';
import { buttonClasses } from '@church-connect/ui';

/**
 * Anonymous public forms (visitor registration + prayer requests).
 * They call the rate-limited public intake endpoints; the target church is
 * derived server-side from the site's tenant slug.
 */

interface SubmittedState {
  reference: string;
}

export function VisitorRegistrationForm({ slug }: { slug: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<SubmittedState | null>(null);
  const [form, setForm] = useState({ fullName: '', phone: '', email: '', note: '' });

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/public/tenant/${slug}/visitor-registration`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: form.fullName,
          ...(form.phone ? { phone: form.phone } : {}),
          ...(form.email ? { email: form.email } : {}),
          ...(form.note ? { note: form.note } : {}),
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body?.error?.message ?? 'Submission failed.');
      setDone({ reference: body.reference });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Submission failed.');
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div className="rounded-[var(--cc-radius-lg)] border border-[var(--cc-border)] p-6 text-center">
        <CheckCircle2 className="mx-auto text-[var(--tenant-accent)]" size={32} />
        <p className="mt-3 font-heading text-xl font-semibold">Karibu — welcome!</p>
        <p className="mt-2 text-sm text-[var(--cc-text-muted)]">
          Your registration reference is <span className="font-mono font-semibold">{done.reference}</span>.
          Someone from our welcome team will reach out before Sunday.
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-4 rounded-[var(--cc-radius-lg)] border border-[var(--cc-border)] p-6">
      <div>
        <label htmlFor="v-name" className="block text-sm font-medium mb-1">Full name</label>
        <input
          id="v-name" required maxLength={120}
          className="w-full h-10 rounded-md border border-[var(--cc-border)] bg-transparent px-3 text-sm"
          value={form.fullName}
          onChange={(e) => setForm((p) => ({ ...p, fullName: e.target.value }))}
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="v-phone" className="block text-sm font-medium mb-1">Phone (optional)</label>
          <input
            id="v-phone" maxLength={20} placeholder="+254 7xx xxx xxx"
            className="w-full h-10 rounded-md border border-[var(--cc-border)] bg-transparent px-3 text-sm"
            value={form.phone}
            onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))}
          />
        </div>
        <div>
          <label htmlFor="v-email" className="block text-sm font-medium mb-1">Email (optional)</label>
          <input
            id="v-email" type="email" maxLength={200}
            className="w-full h-10 rounded-md border border-[var(--cc-border)] bg-transparent px-3 text-sm"
            value={form.email}
            onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
          />
        </div>
      </div>
      <div>
        <label htmlFor="v-note" className="block text-sm font-medium mb-1">Anything we should know? (optional)</label>
        <textarea
          id="v-note" rows={3} maxLength={1000}
          className="w-full rounded-md border border-[var(--cc-border)] bg-transparent px-3 py-2 text-sm"
          value={form.note}
          onChange={(e) => setForm((p) => ({ ...p, note: e.target.value }))}
        />
      </div>
      {error ? <p className="text-sm text-[var(--cc-danger)]">{error}</p> : null}
      <button type="submit" disabled={busy} className={buttonClasses('primary', 'lg')}>
        {busy ? <Loader2 size={16} className="animate-spin inline mr-2" /> : null}
        Register my visit
      </button>
    </form>
  );
}

export function PrayerRequestForm({ slug }: { slug: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<SubmittedState | null>(null);
  const [form, setForm] = useState({ content: '', isAnonymous: true });

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/public/tenant/${slug}/prayer-requests`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: form.content, isAnonymous: form.isAnonymous }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body?.error?.message ?? 'Submission failed.');
      setDone({ reference: body.reference });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Submission failed.');
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div className="rounded-[var(--cc-radius-lg)] border border-[var(--cc-border)] p-6 text-center">
        <CheckCircle2 className="mx-auto text-[var(--tenant-accent)]" size={32} />
        <p className="mt-3 font-heading text-xl font-semibold">We have received your request</p>
        <p className="mt-2 text-sm text-[var(--cc-text-muted)]">
          Reference <span className="font-mono font-semibold">{done.reference}</span>. Our pastoral team
          prays over every request — requests from this form stay confidential to the team.
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-4 rounded-[var(--cc-radius-lg)] border border-[var(--cc-border)] p-6">
      <div>
        <label htmlFor="p-content" className="block text-sm font-medium mb-1">Your prayer request</label>
        <textarea
          id="p-content" required rows={5} minLength={5} maxLength={4000}
          placeholder="Share as much or as little as you wish…"
          className="w-full rounded-md border border-[var(--cc-border)] bg-transparent px-3 py-2 text-sm"
          value={form.content}
          onChange={(e) => setForm((p) => ({ ...p, content: e.target.value }))}
        />
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={form.isAnonymous}
          onChange={(e) => setForm((p) => ({ ...p, isAnonymous: e.target.checked }))}
        />
        Submit anonymously
      </label>
      {error ? <p className="text-sm text-[var(--cc-danger)]">{error}</p> : null}
      <button type="submit" disabled={busy} className={buttonClasses('primary', 'lg')}>
        {busy ? <Loader2 size={16} className="animate-spin inline mr-2" /> : null}
        Send prayer request
      </button>
    </form>
  );
}
