'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { CheckCircle2, Circle } from 'lucide-react';
import { browserApi } from '@/lib/api';

/** Toggle reconciliation state of a bank transaction. */
export function ReconcileToggle({ transactionId, reconciled }: { transactionId: string; reconciled: boolean }) {
  const router = useRouter();
  const api = browserApi();
  const [busy, setBusy] = useState(false);

  async function toggle() {
    setBusy(true);
    try {
      await api.accounting.reconcile(transactionId, !reconciled);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      onClick={toggle}
      disabled={busy}
      className={`inline-flex items-center gap-1.5 text-xs font-medium transition disabled:opacity-50 ${
        reconciled ? 'text-[var(--cc-success)]' : 'text-[var(--cc-text-subtle)] hover:text-brand'
      }`}
    >
      {reconciled ? <CheckCircle2 size={15} /> : <Circle size={15} />}
      {reconciled ? 'Reconciled' : 'Pending'}
    </button>
  );
}
