'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, Plus, Send } from 'lucide-react';
import { Button, Card, CardHeader, FormField, Input, Textarea } from '@church-connect/ui';
import { browserApi } from '@/lib/api';

export function NewSermonForm() {
  const router = useRouter();
  const api = browserApi();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({ title: '', scriptureRef: '', description: '' });

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.sermons.create({
        title: form.title,
        ...(form.scriptureRef ? { scriptureRef: form.scriptureRef } : {}),
        ...(form.description ? { description: form.description } : {}),
      });
      router.refresh();
      setOpen(false);
      setForm({ title: '', scriptureRef: '', description: '' });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create the sermon.');
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <Button onClick={() => setOpen(true)}>
        <Plus size={16} /> New sermon
      </Button>
    );
  }

  return (
    <Card className="w-full max-w-md">
      <CardHeader title="New sermon" description="Created as a draft — publish when ready" />
      <form onSubmit={submit} className="p-5 space-y-4">
        <FormField label="Title" htmlFor="s-title">
          <Input id="s-title" required value={form.title} onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))} />
        </FormField>
        <FormField label="Scripture reference" htmlFor="s-ref">
          <Input id="s-ref" placeholder="John 3:16-21" value={form.scriptureRef} onChange={(e) => setForm((p) => ({ ...p, scriptureRef: e.target.value }))} />
        </FormField>
        <FormField label="Description" htmlFor="s-desc">
          <Textarea id="s-desc" value={form.description} onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))} />
        </FormField>
        {error ? <p className="text-sm text-[var(--cc-danger)]">{error}</p> : null}
        <div className="flex gap-2">
          <Button type="submit" disabled={busy}>
            {busy ? <Loader2 size={14} className="animate-spin" /> : null} Create draft
          </Button>
          <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
        </div>
      </form>
    </Card>
  );
}

export function PublishSermonButton({ sermonId }: { sermonId: string }) {
  const router = useRouter();
  const api = browserApi();
  const [busy, setBusy] = useState(false);

  async function publish() {
    setBusy(true);
    try {
      await api.sermons.publish(sermonId);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button size="sm" variant="outline" onClick={publish} disabled={busy}>
      {busy ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />} Publish
    </Button>
  );
}
