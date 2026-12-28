'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, Pencil, Trash2, X } from 'lucide-react';
import { Button, Card, FormField, Input } from '@church-connect/ui';
import { browserApi } from '@/lib/api';

export function EntityActions({
  kind,
  id,
  name,
  description,
  extra,
  backHref,
}: {
  kind: 'family' | 'ministry' | 'group' | 'event';
  id: string;
  name: string;
  description?: string | null;
  extra?: { status?: string; location?: string | null; category?: string | null };
  backHref: string;
}) {
  const router = useRouter();
  const api = useMemo(() => browserApi(), []);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [title, setTitle] = useState(name);
  const [desc, setDesc] = useState(description ?? '');
  const [location, setLocation] = useState(extra?.location ?? '');
  const [status, setStatus] = useState(extra?.status ?? 'published');

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (kind === 'family') {
        await api.families.update(id, { familyName: title.trim(), notes: desc.trim() || undefined });
      } else if (kind === 'ministry') {
        await api.ministries.update(id, { name: title.trim(), description: desc.trim() || undefined });
      } else if (kind === 'group') {
        await api.groups.update(id, {
          name: title.trim(),
          description: desc.trim() || undefined,
          location: location.trim() || undefined,
        });
      } else {
        await api.events.update(id, {
          title: title.trim(),
          description: desc.trim() || undefined,
          location: location.trim() || undefined,
          status,
        });
      }
      setEditing(false);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : `Could not update ${kind}.`);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!window.confirm(`Delete ${kind} "${name}"? This cannot be undone.`)) return;
    setBusy(true);
    setError(null);
    try {
      if (kind === 'family') await api.families.remove(id);
      else if (kind === 'ministry') await api.ministries.remove(id);
      else if (kind === 'group') await api.groups.remove(id);
      else await api.events.remove(id);
      router.push(backHref);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : `Could not delete ${kind}.`);
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <Button size="sm" variant="outline" onClick={() => setEditing((v) => !v)} disabled={busy}>
          {editing ? <X size={14} /> : <Pencil size={14} />}
          {editing ? 'Cancel' : 'Edit'}
        </Button>
        <Button size="sm" variant="outline" onClick={remove} disabled={busy}>
          {busy ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} className="text-[var(--cc-danger)]" />}
          Delete
        </Button>
      </div>
      {error && !editing ? <p role="alert" className="text-sm text-[var(--cc-danger)]">{error}</p> : null}

      {editing ? (
        <Card className="p-5 max-w-xl">
          <form onSubmit={save} className="space-y-3">
            <FormField label={kind === 'event' ? 'Title' : 'Name'}>
              <Input value={title} onChange={(e) => setTitle(e.target.value)} required />
            </FormField>
            <FormField label={kind === 'family' ? 'Notes' : 'Description'}>
              <Input value={desc} onChange={(e) => setDesc(e.target.value)} />
            </FormField>
            {kind === 'group' || kind === 'event' ? (
              <FormField label="Location">
                <Input value={location} onChange={(e) => setLocation(e.target.value)} />
              </FormField>
            ) : null}
            {kind === 'event' ? (
              <FormField label="Status">
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                  className="w-full text-sm rounded-[var(--cc-radius)] border border-[var(--cc-border)] bg-[var(--cc-surface)] px-3 py-2"
                >
                  <option value="draft">draft</option>
                  <option value="published">published</option>
                  <option value="cancelled">cancelled</option>
                  <option value="completed">completed</option>
                </select>
              </FormField>
            ) : null}
            {error ? <p role="alert" className="text-sm text-[var(--cc-danger)]">{error}</p> : null}
            <div className="flex items-center gap-2 pt-1">
              <Button size="sm" type="submit" disabled={busy}>
                {busy ? <Loader2 size={14} className="animate-spin" /> : null}
                Save changes
              </Button>
              <Button size="sm" variant="outline" type="button" onClick={() => setEditing(false)} disabled={busy}>
                Cancel
              </Button>
            </div>
          </form>
        </Card>
      ) : null}
    </div>
  );
}
