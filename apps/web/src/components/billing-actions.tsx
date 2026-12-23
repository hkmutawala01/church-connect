'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { Button } from '@church-connect/ui';
import { browserApi } from '@/lib/api';

/** Issue this month's invoices for every live subscription (idempotent). */
export function IssueInvoicesButton() {
  const router = useRouter();
  const api = browserApi();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function issue() {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const res = await api.platform.issueInvoices();
      setResult(
        res.created > 0
          ? `${res.created} invoice${res.created === 1 ? '' : 's'} issued for ${res.periodStart} · ${res.skipped} already invoiced`
          : `All subscriptions already invoiced for ${res.periodStart}`,
      );
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="text-right">
      <Button onClick={issue} disabled={busy}>
        {busy ? <Loader2 size={14} className="animate-spin" /> : null}
        Issue this month&rsquo;s invoices
      </Button>
      {result ? <p className="mt-1.5 text-xs text-[var(--cc-success)]">{result}</p> : null}
      {error ? <p className="mt-1.5 text-xs text-[var(--cc-danger)]">{error}</p> : null}
    </div>
  );
}

/** Mark an issued invoice as paid. */
export function MarkPaidButton({ invoiceId }: { invoiceId: string }) {
  const router = useRouter();
  const api = browserApi();
  const [busy, setBusy] = useState(false);

  async function markPaid() {
    setBusy(true);
    try {
      await api.platform.markInvoicePaid(invoiceId);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      onClick={markPaid}
      disabled={busy}
      className="text-xs font-medium text-brand hover:underline disabled:opacity-50"
    >
      {busy ? 'Recording…' : 'Mark paid'}
    </button>
  );
}
