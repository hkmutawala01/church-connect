'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Check, Loader2, X } from 'lucide-react';
import { Button } from '@church-connect/ui';
import { browserApi } from '@/lib/api';

/** Approve / reject actions for submitted expense requests. */
export function ExpenseDecision({ expenseId }: { expenseId: string }) {
  const router = useRouter();
  const api = browserApi();
  const [busy, setBusy] = useState(false);

  async function decide(decision: 'approved' | 'rejected') {
    setBusy(true);
    try {
      await api.accounting.decideExpense(expenseId, decision);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex items-center gap-1.5">
      <Button size="sm" variant="outline" disabled={busy} onClick={() => decide('approved')} title="Approve">
        {busy ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} className="text-[var(--cc-success)]" />}
      </Button>
      <Button size="sm" variant="outline" disabled={busy} onClick={() => decide('rejected')} title="Reject">
        <X size={13} className="text-[var(--cc-danger)]" />
      </Button>
    </div>
  );
}
