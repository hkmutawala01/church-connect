import { notFound, redirect } from 'next/navigation';
import { getServerSession } from '@/lib/session';
import { serverApi } from '@/lib/server-api';
import { Badge, Card, CardHeader, PageHeader, statusTone } from '@church-connect/ui';
import { formatMoney, toMinorUnits } from '@church-connect/validation';
import { JournalEntryActions } from '@/components/journal-entry-actions';

export default async function JournalEntryPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession();
  if (!session) redirect('/login?next=/admin/finance/journal');
  const { id } = await params;
  const api = await serverApi();

  let entry: Awaited<ReturnType<typeof api.accounting.journalDetail>> | null = null;
  try {
    entry = await api.accounting.journalDetail(id);
  } catch {
    entry = null;
  }
  if (!entry) notFound();

  const totalDebit = entry.lines.reduce((sum, line) => sum + toMinorUnits(line.debit), 0);
  const totalCredit = entry.lines.reduce((sum, line) => sum + toMinorUnits(line.credit), 0);

  return (
    <div>
      <PageHeader
        title={entry.description}
        description={`${entry.entryDate} · ${entry.reference ?? 'no reference'}`}
        actions={<JournalEntryActions entryId={entry.id} status={entry.status} />}
      />

      <Card>
        <CardHeader
          title="Entry lines"
          description="Double-entry posting"
          action={<Badge tone={statusTone(entry.status === 'posted' ? 'active' : entry.status)}>{entry.status}</Badge>}
        />
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs uppercase tracking-wide text-[var(--cc-text-subtle)] border-b border-[var(--cc-border)]">
              <th className="px-5 py-3 font-medium">Account</th>
              <th className="px-5 py-3 font-medium">Memo</th>
              <th className="px-5 py-3 font-medium text-right">Debit</th>
              <th className="px-5 py-3 font-medium text-right">Credit</th>
            </tr>
          </thead>
          <tbody>
            {entry.lines.map((line) => (
              <tr key={line.id} className="border-b border-[var(--cc-border)] last:border-0">
                <td className="px-5 py-3">
                  <span className="font-mono text-xs text-[var(--cc-text-subtle)] mr-2">{line.accountCode}</span>
                  {line.accountName}
                </td>
                <td className="px-5 py-3 text-[var(--cc-text-muted)]">{line.memo ?? '—'}</td>
                <td className="px-5 py-3 text-right tabular-nums">{line.debit === '0.00' ? '' : formatMoney(toMinorUnits(line.debit))}</td>
                <td className="px-5 py-3 text-right tabular-nums">{line.credit === '0.00' ? '' : formatMoney(toMinorUnits(line.credit))}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-[var(--cc-border)] font-semibold">
              <td className="px-5 py-3" colSpan={2}>
                Totals {totalDebit === totalCredit ? '— balanced ✓' : '— UNBALANCED'}
              </td>
              <td className="px-5 py-3 text-right tabular-nums">{formatMoney(totalDebit)}</td>
              <td className="px-5 py-3 text-right tabular-nums">{formatMoney(totalCredit)}</td>
            </tr>
          </tfoot>
        </table>
      </Card>
    </div>
  );
}
