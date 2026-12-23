'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, Lock } from 'lucide-react';
import { Button, Card, CardHeader, Textarea } from '@church-connect/ui';
import { browserApi } from '@/lib/api';

/** Add an encrypted pastoral note (the API encrypts before storage). */
export function AddNoteForm({ caseId }: { caseId: string }) {
  const router = useRouter();
  const api = browserApi();
  const [content, setContent] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!content.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await api.pastoral.addNote(caseId, content.trim());
      setContent('');
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the note.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader
        title="Add confidential note"
        description="Encrypted with AES-256-GCM before it reaches the database"
        action={<Lock size={15} className="text-brand" />}
      />
      <form onSubmit={submit} className="p-5 space-y-3">
        <Textarea
          value={content}
          onChange={(e) => setContent(e.target.value)}
          placeholder="Session observations, agreed next steps…"
          className="min-h-28"
        />
        {error ? <p className="text-sm text-[var(--cc-danger)]">{error}</p> : null}
        <Button type="submit" size="sm" disabled={busy || !content.trim()}>
          {busy ? <Loader2 size={14} className="animate-spin" /> : <Lock size={14} />} Save encrypted note
        </Button>
      </form>
    </Card>
  );
}
