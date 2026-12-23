'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, Megaphone, Send } from 'lucide-react';
import { Button, Card, CardHeader, FormField, Input, Select, Textarea } from '@church-connect/ui';
import { browserApi } from '@/lib/api';

export function AnnouncementForm() {
  const router = useRouter();
  const api = browserApi();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({ title: '', body: '', audience: 'all' });

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.comms.createAnnouncement(form);
      router.refresh();
      setOpen(false);
      setForm({ title: '', body: '', audience: 'all' });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not publish.');
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <Button variant="outline" onClick={() => setOpen(true)}>
        <Megaphone size={16} /> Announcement
      </Button>
    );
  }

  return (
    <Card className="w-full max-w-md">
      <CardHeader title="New announcement" />
      <form onSubmit={submit} className="p-5 space-y-4">
        <FormField label="Title" htmlFor="a-title">
          <Input id="a-title" required value={form.title} onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))} />
        </FormField>
        <FormField label="Body" htmlFor="a-body">
          <Textarea id="a-body" required value={form.body} onChange={(e) => setForm((p) => ({ ...p, body: e.target.value }))} />
        </FormField>
        <FormField label="Audience" htmlFor="a-audience">
          <Select id="a-audience" value={form.audience} onChange={(e) => setForm((p) => ({ ...p, audience: e.target.value }))}>
            <option value="all">Everyone</option>
            <option value="members">Members</option>
            <option value="leaders">Leaders</option>
          </Select>
        </FormField>
        {error ? <p className="text-sm text-[var(--cc-danger)]">{error}</p> : null}
        <div className="flex gap-2">
          <Button type="submit" disabled={busy}>{busy ? <Loader2 size={14} className="animate-spin" /> : null} Publish</Button>
          <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
        </div>
      </form>
    </Card>
  );
}

export function CampaignForm() {
  const router = useRouter();
  const api = browserApi();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({ title: '', body: '' });

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.comms.createCampaign({ ...form, channel: 'in_app' });
      // The worker dispatches within seconds — refresh shortly to show it.
      setTimeout(() => router.refresh(), 1500);
      setOpen(false);
      setForm({ title: '', body: '' });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not queue the campaign.');
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <Button onClick={() => setOpen(true)}>
        <Send size={16} /> Campaign
      </Button>
    );
  }

  return (
    <Card className="w-full max-w-md">
      <CardHeader title="New campaign" description="Dispatched asynchronously by the job queue" />
      <form onSubmit={submit} className="p-5 space-y-4">
        <FormField label="Title" htmlFor="c-title">
          <Input id="c-title" required value={form.title} onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))} />
        </FormField>
        <FormField label="Message" htmlFor="c-body">
          <Textarea id="c-body" required value={form.body} onChange={(e) => setForm((p) => ({ ...p, body: e.target.value }))} />
        </FormField>
        {error ? <p className="text-sm text-[var(--cc-danger)]">{error}</p> : null}
        <div className="flex gap-2">
          <Button type="submit" disabled={busy}>{busy ? <Loader2 size={14} className="animate-spin" /> : null} Queue campaign</Button>
          <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
        </div>
      </form>
    </Card>
  );
}
