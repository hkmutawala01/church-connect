'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, Plus } from 'lucide-react';
import { Button, Card, CardHeader, FormField, Input, Textarea } from '@church-connect/ui';
import { browserApi } from '@/lib/api';

/** Create a service plan (draft). */
export function NewPlanForm() {
  const router = useRouter();
  const api = browserApi();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({
    title: '',
    planDate: new Date().toISOString().slice(0, 10),
    notes: '',
  });

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.worship.createPlan({
        title: form.title,
        planDate: form.planDate,
        ...(form.notes ? { notes: form.notes } : {}),
      });
      router.refresh();
      setOpen(false);
      setForm({ title: '', planDate: new Date().toISOString().slice(0, 10), notes: '' });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create the plan.');
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <Button onClick={() => setOpen(true)}>
        <Plus size={16} /> New service plan
      </Button>
    );
  }

  return (
    <Card className="w-full max-w-md">
      <CardHeader title="New service plan" description="Plan the order of service and team" />
      <form onSubmit={submit} className="p-5 space-y-4">
        <FormField label="Title" htmlFor="w-title">
          <Input id="w-title" required placeholder="Sunday Celebration" value={form.title} onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))} />
        </FormField>
        <FormField label="Date" htmlFor="w-date">
          <Input id="w-date" required type="date" value={form.planDate} onChange={(e) => setForm((p) => ({ ...p, planDate: e.target.value }))} />
        </FormField>
        <FormField label="Notes" htmlFor="w-notes">
          <Textarea id="w-notes" placeholder="Theme, transitions, special items…" value={form.notes} onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))} />
        </FormField>
        {error ? <p className="text-sm text-[var(--cc-danger)]">{error}</p> : null}
        <div className="flex gap-2">
          <Button type="submit" disabled={busy}>
            {busy ? <Loader2 size={14} className="animate-spin" /> : null} Create plan
          </Button>
          <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
        </div>
      </form>
    </Card>
  );
}

/** Add a song from the library to a plan (appended at the end). */
export function AddSongToPlan({ planId, songs }: { planId: string; songs: { id: string; title: string }[] }) {
  const router = useRouter();
  const api = browserApi();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [songId, setSongId] = useState('');

  if (songs.length === 0) return null;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!songId) return;
    setBusy(true);
    setError(null);
    try {
      await api.worship.addSongToPlan(planId, { songId });
      setSongId('');
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add the song.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex items-center gap-2">
      <select
        aria-label="Song"
        value={songId}
        onChange={(e) => setSongId(e.target.value)}
        className="h-9 rounded-md border border-[var(--cc-border)] bg-transparent px-2 text-sm"
      >
        <option value="">Add song…</option>
        {songs.map((s) => (
          <option key={s.id} value={s.id}>{s.title}</option>
        ))}
      </select>
      <Button type="submit" size="sm" disabled={busy || !songId}>
        {busy ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
      </Button>
      {error ? <p className="text-xs text-[var(--cc-danger)]">{error}</p> : null}
    </form>
  );
}

/** Mark a plan draft → ready (locks the running order). */
export function MarkReadyButton({ planId }: { planId: string }) {
  const router = useRouter();
  const api = browserApi();
  const [busy, setBusy] = useState(false);

  async function markReady() {
    setBusy(true);
    try {
      await api.worship.updatePlanStatus(planId, 'ready');
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button size="sm" variant="outline" onClick={markReady} disabled={busy}>
      {busy ? <Loader2 size={14} className="animate-spin" /> : null} Mark ready
    </Button>
  );
}
