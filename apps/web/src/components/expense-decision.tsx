'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Banknote, Check, Loader2, Trash2, X } from 'lucide-react';
import { Button } from '@church-connect/ui';
import { browserApi } from '@/lib/api';

/** Approve / reject / delete (submitted) and mark paid (approved) actions for expense requests. */
export function ExpenseDecision({ expenseId, status = 'submitted' }: { expenseId: string; status?: string }) {
  const router = useRouter();
  const api = browserApi();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function decide(decision: 'approved' | 'rejected' | 'paid') {
    setBusy(true);
    setError(null);
    try {
      await api.accounting.decideExpense(expenseId, decision);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!window.confirm('Delete this submitted expense request?')) return;
    setBusy(true);
    setError(null);
    try {
      await api.accounting.deleteExpense(expenseId);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete expense.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex items-center gap-1.5">
      {error ? <span className="text-xs text-[var(--cc-danger)]">{error}</span> : null}
      {status === 'submitted' ? (
        <>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => decide('approved')} title="Approve">
            {busy ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} className="text-[var(--cc-success)]" />}
          </Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => decide('rejected')} title="Reject">
            <X size={13} className="text-[var(--cc-danger)]" />
          </Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={remove} title="Delete request">
            <Trash2 size={13} className="text-[var(--cc-danger)]" />
          </Button>
        </>
      ) : null}
      {status === 'approved' ? (
        <Button size="sm" variant="outline" disabled={busy} onClick={() => decide('paid')} title="Mark paid">
          {busy ? <Loader2 size={13} className="animate-spin" /> : <Banknote size={13} />} Mark paid
        </Button>
      ) : null}
    </div>
  );
}
