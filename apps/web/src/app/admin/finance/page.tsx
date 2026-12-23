import { redirect } from 'next/navigation';
import { CheckCircle2, XCircle } from 'lucide-react';
import { getServerSession } from '@/lib/session';
import { serverApi } from '@/lib/server-api';
import { Card, CardHeader, DataTable, PageHeader } from '@church-connect/ui';
import { formatMoney, toMinorUnits } from '@church-connect/validation';

export const metadata = { title: 'Accounting' };

export default async function FinancePage() {
  const session = await getServerSession();
  if (!session) redirect('/login?next=/admin/finance');
  const api = await serverApi();

  const trial = await api.accounting.trialBalance().catch(() => null);

  return (
    <div>
      <PageHeader
        title="Accounting"
        description="Chart of accounts and the double-entry ledger. Posted entries are immutable — corrections are reversals."
      />

      <Card>
        <CardHeader
          title="Trial balance"
          description="Live totals from posted journal entries"
          action={
            trial?.balanced ? (
              <span className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--cc-success)]">
                <CheckCircle2 size={16} /> Balanced — debits equal credits
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--cc-danger)]">
                <XCircle size={16} /> Out of balance
              </span>
            )
          }
        />
        <DataTable
          rows={trial?.accounts.filter((a) => a.debit !== '0.00' || a.credit !== '0.00') ?? []}
          rowKey={(row) => row.accountId}
          columns={[
            { key: 'code', header: 'Code', render: (row) => <span className="font-mono text-xs">{row.code}</span> },
            { key: 'name', header: 'Account', render: (row) => <span className="font-medium">{row.name}</span> },
            { key: 'type', header: 'Type', render: (row) => <span className="text-[var(--cc-text-muted)] capitalize">{row.type}</span> },
            { key: 'debit', header: 'Debit', render: (row) => <span className="tabular-nums">{formatMoney(toMinorUnits(row.debit))}</span> },
            { key: 'credit', header: 'Credit', render: (row) => <span className="tabular-nums">{formatMoney(toMinorUnits(row.credit))}</span> },
          ]}
        />
        {trial ? (
          <div className="px-5 py-4 border-t-2 border-[var(--cc-border)] flex justify-end gap-8 text-sm font-semibold">
            <span>Total debits: <span className="tabular-nums">{formatMoney(toMinorUnits(trial.totalDebit))}</span></span>
            <span>Total credits: <span className="tabular-nums">{formatMoney(toMinorUnits(trial.totalCredit))}</span></span>
          </div>
        ) : null}
      </Card>
    </div>
  );
}
