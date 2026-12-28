import { redirect } from 'next/navigation';
import { Landmark } from 'lucide-react';
import { getServerSession } from '@/lib/session';
import { serverApi } from '@/lib/server-api';
import { Badge, Card, CardHeader, DataTable, PageHeader, StatCard } from '@church-connect/ui';
import { formatMoney, toMinorUnits } from '@church-connect/validation';
import { ReconcileToggle } from '@/components/reconcile-toggle';
import { BankTransactionDelete } from '@/components/bank-tx-actions';

export const metadata = { title: 'Bank' };

export default async function BankPage() {
  const session = await getServerSession();
  if (!session) redirect('/login?next=/admin/finance/bank');
  const api = await serverApi();

  const overview = await api.accounting.bank().catch(() => null);

  return (
    <div>
      <PageHeader
        title="Bank & reconciliation"
        description="Bank accounts and statement matching. Only masked account numbers are stored."
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {(overview?.accounts ?? []).map((account) => (
          <StatCard
            key={account.id}
            label={account.name}
            value={formatMoney(toMinorUnits(account.inflow) - toMinorUnits(account.outflow))}
            hint={`${account.bankName ?? ''} ${account.accountMask ?? ''} · net of flows`}
            icon={<Landmark size={18} />}
          />
        ))}
        <StatCard
          label="Unreconciled transactions"
          value={overview?.unreconciledCount ?? 0}
          hint="Awaiting statement matching"
        />
      </div>

      <Card className="mt-6">
        <CardHeader title="Recent bank transactions" description="Toggle transactions as you match them to the statement" />
        <DataTable
          rows={overview?.recentTransactions ?? []}
          rowKey={(row) => row.id}
          columns={[
            { key: 'date', header: 'Date', render: (row) => <span className="text-[var(--cc-text-muted)]">{row.transactionDate}</span> },
            { key: 'reference', header: 'Reference', render: (row) => row.reference ?? '—' },
            {
              key: 'direction',
              header: 'Direction',
              render: (row) => (
                <Badge tone={row.direction === 'in' ? 'success' : 'warning'}>{row.direction === 'in' ? 'In' : 'Out'}</Badge>
              ),
            },
            { key: 'amount', header: 'Amount', render: (row) => <span className="font-semibold tabular-nums">{formatMoney(toMinorUnits(row.amount))}</span> },
            { key: 'reconciled', header: 'Reconciliation', render: (row) => <ReconcileToggle transactionId={row.id} reconciled={row.reconciled} /> },
            { key: 'actions', header: '', render: (row) => <BankTransactionDelete transactionId={row.id} reconciled={row.reconciled} /> },
          ]}
        />
      </Card>
    </div>
  );
}
