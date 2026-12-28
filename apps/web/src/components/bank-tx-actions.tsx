'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, Trash2 } from 'lucide-react';
import { Button } from '@church-connect/ui';
import { browserApi } from '@/lib/api';

/** Delete action for unreconciled bank transactions. */
export function BankTransactionDelete({ transactionId, reconciled }: { transactionId: string; reconciled: boolean }) {
  const router = useRouter();
  const api = useMemo(() => browserApi(), []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (reconciled) return null;

  async function remove() {
    if (!window.confirm('Delete this unreconciled bank transaction?')) return;
    setBusy(true);
    setError(null);
    try {
      await api.accounting.deleteBankTransaction(transactionId);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete transaction.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex items-center gap-1.5">
      {error ? <span className="text-xs text-[var(--cc-danger)]">{error}</span> : null}
      <Button size="sm" variant="outline" disabled={busy} onClick={remove} title="Delete unreconciled transaction">
        {busy ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} className="text-[var(--cc-danger)]" />}
      </Button>
    </div>
  );
}
