import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ArrowDownLeft, ArrowUpRight, CheckCircle2, XCircle } from 'lucide-react';
import { getServerSession } from '@/lib/session';
import { serverApi } from '@/lib/server-api';
import { Card, CardHeader, DataTable, HeroBanner, StatCard } from '@church-connect/ui';
import { formatMoney, toMinorUnits } from '@church-connect/validation';

export const metadata = { title: 'Accounting' };

export default async function FinancePage() {
  const session = await getServerSession();
  if (!session) redirect('/login?next=/admin/finance');
  const api = await serverApi();

  const trial = await api.accounting.trialBalance().catch(() => null);
  const monthLabel = new Intl.DateTimeFormat('en-KE', { month: 'long', year: 'numeric' }).format(new Date());

  return (
    <div>
      <HeroBanner
        title="Financial Dashboard"
        description="Chart of accounts and the double-entry ledger. Posted entries are immutable — corrections are reversals."
        actions={
          <>
            <Link
              href="/admin/finance/journal"
              className="inline-flex items-center rounded-[var(--cc-radius)] bg-white/15 hover:bg-white/25 px-3 py-1.5 text-xs font-medium text-white transition"
            >
              Journal
            </Link>
            <Link
              href="/admin/finance/expenses"
              className="inline-flex items-center rounded-[var(--cc-radius)] bg-white/15 hover:bg-white/25 px-3 py-1.5 text-xs font-medium text-white transition"
            >
              Expenses
            </Link>
            <Link
              href="/admin/finance/bank"
              className="inline-flex items-center rounded-[var(--cc-radius)] bg-white/15 hover:bg-white/25 px-3 py-1.5 text-xs font-medium text-white transition"
            >
              Bank
            </Link>
            <Link
              href="/admin/giving"
              className="inline-flex items-center rounded-[var(--cc-radius)] bg-white/15 hover:bg-white/25 px-3 py-1.5 text-xs font-medium text-white transition"
            >
              Giving
            </Link>
          </>
        }
        meta={
          <>
            <span className="rounded-[var(--cc-radius-sm)] bg-white/15 px-2.5 py-1 text-xs font-medium">{monthLabel}</span>
            <span>
              Ledger Health:{' '}
              <strong className="font-semibold text-white">
                {trial ? (trial.balanced ? 'Balanced' : 'Out of balance') : 'Unavailable'}
              </strong>
            </span>
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-3 mb-6">
        <StatCard
          label="Total Debits"
          value={formatMoney(toMinorUnits(trial?.totalDebit ?? '0'))}
          icon={<ArrowDownLeft size={20} />}
          tone="info"
        />
        <StatCard
          label="Total Credits"
          value={formatMoney(toMinorUnits(trial?.totalCredit ?? '0'))}
          icon={<ArrowUpRight size={20} />}
          tone="success"
        />
        <StatCard
          label="Ledger Status"
          value={trial ? (trial.balanced ? 'Balanced' : 'Check') : '—'}
          icon={trial?.balanced ? <CheckCircle2 size={20} /> : <XCircle size={20} />}
          tone={trial?.balanced ? 'success' : 'danger'}
        />
      </div>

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
