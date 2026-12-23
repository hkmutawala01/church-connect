'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { Button, Input } from '@church-connect/ui';
import { browserApi } from '@/lib/api';

/** Record a welfare disbursement (requires welfare:approve). */
export function DisburseForm({ caseId, canApprove }: { caseId: string; canApprove: boolean }) {
  const router = useRouter();
  const api = browserApi();
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!canApprove) return null;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.welfare.disburse(caseId, { amount, method: 'mobile_money' });
      setAmount('');
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not record the disbursement.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex items-center gap-2">
      <Input
        type="text"
        placeholder="Amount"
        value={amount}
        onChange={(e) => setAmount(e.target.value)}
        className="w-28 text-sm"
        required
      />
      <Button type="submit" size="sm" variant="outline" disabled={busy || !amount}>
        {busy ? <Loader2 size={13} className="animate-spin" /> : null} Disburse
      </Button>
      {error ? <span className="text-xs text-[var(--cc-danger)]">{error}</span> : null}
    </form>
  );
}
