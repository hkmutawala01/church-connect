'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, RotateCcw, Send, Trash2 } from 'lucide-react';
import { Button } from '@church-connect/ui';
import { browserApi } from '@/lib/api';

/** Post / delete draft / reverse actions for a journal entry (permission-checked server-side). */
export function JournalEntryActions({ entryId, status }: { entryId: string; status: string }) {
  const router = useRouter();
  const api = browserApi();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function post() {
    setBusy(true);
    setError(null);
    try {
      await api.accounting.postEntry(entryId);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not post the entry.');
    } finally {
      setBusy(false);
    }
  }

  async function deleteDraft() {
    if (!window.confirm('Delete this draft journal entry?')) return;
    setBusy(true);
    setError(null);
    try {
      await api.accounting.deleteDraftEntry(entryId);
      router.push('/admin/finance/journal');
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete the draft entry.');
    } finally {
      setBusy(false);
    }
  }

  async function reverse() {
    setBusy(true);
    setError(null);
    try {
      await api.accounting.reverseEntry(entryId);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reverse the entry.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex items-center gap-2">
      {error ? <span className="text-sm text-[var(--cc-danger)]">{error}</span> : null}
      {status === 'draft' ? (
        <>
          <Button size="sm" onClick={post} disabled={busy}>
            {busy ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />} Post entry
          </Button>
          <Button size="sm" variant="outline" onClick={deleteDraft} disabled={busy}>
            {busy ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} className="text-[var(--cc-danger)]" />} Delete draft
          </Button>
        </>
      ) : null}
      {status === 'posted' ? (
        <Button size="sm" variant="outline" onClick={reverse} disabled={busy}>
          {busy ? <Loader2 size={14} className="animate-spin" /> : <RotateCcw size={14} />} Reverse
        </Button>
      ) : null}
    </div>
  );
}
