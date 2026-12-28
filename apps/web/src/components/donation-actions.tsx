'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, RotateCcw } from 'lucide-react';
import { Button } from '@church-connect/ui';
import { browserApi } from '@/lib/api';

/** Reverse a completed manual donation via an append-only mirror journal entry. */
export function DonationActions({ donationId, status }: { donationId: string; status: string }) {
  const router = useRouter();
  const api = useMemo(() => browserApi(), []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (status !== 'completed') return null;

  async function reverse() {
    const reason = window.prompt('Reason for reversing this donation (min 5 characters):');
    if (!reason || reason.trim().length < 5) return;
    setBusy(true);
    setError(null);
    try {
      await api.giving.reverseDonation(donationId, reason.trim());
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reverse donation.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex items-center gap-2">
      {error ? <span className="text-xs text-[var(--cc-danger)]">{error}</span> : null}
      <Button size="sm" variant="outline" onClick={reverse} disabled={busy} title="Reverse donation">
        {busy ? <Loader2 size={13} className="animate-spin" /> : <RotateCcw size={13} />} Reverse
      </Button>
    </div>
  );
}
