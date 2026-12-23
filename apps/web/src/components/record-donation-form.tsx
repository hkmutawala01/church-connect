'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, Plus } from 'lucide-react';
import { Button, Card, CardHeader, FormField, Input, Select, Textarea } from '@church-connect/ui';
import { browserApi } from '@/lib/api';
import { formatMoney, toMinorUnits } from '@church-connect/validation';

/** Records a donation — one API call creates donation, payment, receipt AND
 * a balanced posted journal entry. */
export function RecordDonationForm({ funds }: { funds: { id: string; name: string }[] }) {
  const router = useRouter();
  const api = useMemo(() => browserApi(), []);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [form, setForm] = useState({
    fundId: funds[0]?.id ?? '',
    amount: '',
    channel: 'cash',
    donationDate: new Date().toISOString().slice(0, 10),
    notes: '',
  });

  function update(field: keyof typeof form) {
    return (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
      setForm((prev) => ({ ...prev, [field]: e.target.value }));
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setSuccess(null);
    setBusy(true);
    try {
      const result = await api.giving.recordDonation({
        fundId: form.fundId,
        amount: form.amount,
        channel: form.channel,
        donationDate: form.donationDate,
        ...(form.notes ? { notes: form.notes } : {}),
      });
      setSuccess(`Recorded — receipt ${result.receipt.receiptNumber}. The ledger entry was posted balanced.`);
      setForm((prev) => ({ ...prev, amount: '', notes: '' }));
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not record the donation.');
    } finally {
      setBusy(false);
    }
  }

  const preview = (() => {
    try {
      return form.amount ? formatMoney(toMinorUnits(form.amount)) : null;
    } catch {
      return 'Invalid amount';
    }
  })();

  if (!open) {
    return (
      <Button onClick={() => setOpen(true)}>
        <Plus size={16} /> Record donation
      </Button>
    );
  }

  return (
    <Card className="w-full max-w-lg">
      <CardHeader
        title="Record a donation"
        description="Creates the donation, payment record, receipt and a balanced ledger entry"
      />
      <form onSubmit={handleSubmit} className="p-5 space-y-4">
        <FormField label="Fund" htmlFor="d-fund">
          <Select id="d-fund" value={form.fundId} onChange={update('fundId')}>
            {funds.map((fund) => (
              <option key={fund.id} value={fund.id}>
                {fund.name}
              </option>
            ))}
          </Select>
        </FormField>
        <div className="grid grid-cols-2 gap-3">
          <FormField label="Amount (KES)" htmlFor="d-amount" hint={preview ?? undefined}>
            <Input id="d-amount" required placeholder="1500.00" value={form.amount} onChange={update('amount')} />
          </FormField>
          <FormField label="Channel" htmlFor="d-channel">
            <Select id="d-channel" value={form.channel} onChange={update('channel')}>
              <option value="cash">Cash</option>
              <option value="mobile_money">Mobile money</option>
              <option value="bank">Bank transfer</option>
              <option value="other">Other</option>
            </Select>
          </FormField>
        </div>
        <FormField label="Date" htmlFor="d-date">
          <Input id="d-date" type="date" value={form.donationDate} onChange={update('donationDate')} />
        </FormField>
        <FormField label="Notes" htmlFor="d-notes">
          <Textarea id="d-notes" value={form.notes} onChange={update('notes')} />
        </FormField>
        {error ? <p className="text-sm text-[var(--cc-danger)]">{error}</p> : null}
        {success ? <p className="text-sm text-[var(--cc-success)]">{success}</p> : null}
        <div className="flex gap-2">
          <Button type="submit" disabled={busy}>
            {busy ? <Loader2 size={16} className="animate-spin" /> : null} Save donation
          </Button>
          <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
            Close
          </Button>
        </div>
      </form>
    </Card>
  );
}
