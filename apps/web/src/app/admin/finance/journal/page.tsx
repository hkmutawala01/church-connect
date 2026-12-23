import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getServerSession } from '@/lib/session';
import { serverApi } from '@/lib/server-api';
import { Badge, Card, CardHeader, DataTable, PageHeader, Pagination, statusTone } from '@church-connect/ui';
import { formatMoney, toMinorUnits } from '@church-connect/validation';

export const metadata = { title: 'Journal' };

interface JournalRow {
  id: string;
  entryDate: string;
  reference: string | null;
  description: string;
  status: string;
  reversedEntryId: string | null;
  amount: string;
}

export default async function JournalPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const session = await getServerSession();
  if (!session) redirect('/login?next=/admin/finance/journal');
  const api = await serverApi();
  const params = await searchParams;
  const page = Number(params.page ?? '1') || 1;

  const result = await api.accounting.journal(page).catch(() => null);
  const rows: JournalRow[] = result?.items ?? [];

  return (
    <div>
      <PageHeader
        title="General journal"
        description={`${result?.total ?? 0} entries. Every donation and expense posts here automatically.`}
      />
      <Card>
        <CardHeader title="Entries" description="Newest first" />
        <DataTable<JournalRow>
          rows={rows}
          rowKey={(row) => row.id}
          columns={[
            {
              key: 'date',
              header: 'Date',
              render: (row) => (
                <Link href={`/admin/finance/journal/${row.id}`} className="font-medium text-brand hover:underline">
                  {row.entryDate}
                </Link>
              ),
            },
            { key: 'ref', header: 'Ref', render: (row) => <span className="text-xs text-[var(--cc-text-subtle)]">{row.reference ?? '—'}</span> },
            { key: 'description', header: 'Description', render: (row) => row.description },
            { key: 'status', header: 'Status', render: (row) => <Badge tone={statusTone(row.status === 'posted' ? 'active' : row.status)}>{row.status}</Badge> },
            { key: 'amount', header: 'Amount', render: (row) => <span className="font-semibold tabular-nums">{formatMoney(toMinorUnits(row.amount))}</span> },
          ]}
        />
        {result ? (
          <Pagination page={result.page} pageSize={result.pageSize} total={result.total} basePath="/admin/finance/journal" />
        ) : null}
      </Card>
    </div>
  );
}
