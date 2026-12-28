'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { CheckCircle2, Loader2, Trash2, XCircle } from 'lucide-react';
import { Button } from '@church-connect/ui';
import { browserApi } from '@/lib/api';

/** Status + delete actions for pledges (delete allowed only when fulfilled = 0). */
export function PledgeActions({
  pledgeId,
  status,
  canDelete,
}: {
  pledgeId: string;
  status: string;
  canDelete: boolean;
}) {
  const router = useRouter();
  const api = useMemo(() => browserApi(), []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function setStatus(next: 'fulfilled' | 'cancelled') {
    setBusy(true);
    setError(null);
    try {
      await api.giving.updatePledge(pledgeId, { status: next });
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update pledge.');
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!window.confirm('Delete this unfulfilled pledge?')) return;
    setBusy(true);
    setError(null);
    try {
      await api.giving.deletePledge(pledgeId);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete pledge.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex items-center gap-1.5">
      {error ? <span className="text-xs text-[var(--cc-danger)]">{error}</span> : null}
      {status === 'open' ? (
        <>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => setStatus('fulfilled')} title="Mark fulfilled">
            {busy ? <Loader2 size={13} className="animate-spin" /> : <CheckCircle2 size={13} className="text-[var(--cc-success)]" />}
          </Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => setStatus('cancelled')} title="Cancel pledge">
            <XCircle size={13} className="text-[var(--cc-warning)]" />
          </Button>
        </>
      ) : null}
      {canDelete ? (
        <Button size="sm" variant="outline" disabled={busy} onClick={remove} title="Delete pledge">
          <Trash2 size={13} className="text-[var(--cc-danger)]" />
        </Button>
      ) : null}
    </div>
  );
}
