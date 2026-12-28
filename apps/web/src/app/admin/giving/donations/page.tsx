import { redirect } from 'next/navigation';
import { getServerSession } from '@/lib/session';
import { serverApi } from '@/lib/server-api';
import { Badge, Card, CardHeader, DataTable, PageHeader, Pagination, statusTone } from '@church-connect/ui';
import { formatMoney, toMinorUnits } from '@church-connect/validation';
import { DonationActions } from '@/components/donation-actions';

export const metadata = { title: 'Donations' };

interface DonationRow {
  id: string;
  amount: string;
  channel: string;
  donationDate: string;
  status: string;
  donorFirstName: string | null;
  donorLastName: string | null;
  fundName: string;
  receiptNumber: string | null;
}

export default async function DonationsPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; fundId?: string }>;
}) {
  const session = await getServerSession();
  if (!session) redirect('/login?next=/admin/giving/donations');
  const api = await serverApi();
  const params = await searchParams;
  const page = Number(params.page ?? '1') || 1;

  const [result, funds] = await Promise.all([
    api.giving.donations({ page, pageSize: 20, fundId: params.fundId }).catch(() => null),
    api.giving.funds().catch(() => ({ items: [] })),
  ]);

  const rows: DonationRow[] = result?.items ?? [];

  return (
    <div>
      <PageHeader
        title="Donation register"
        description={`${result?.total ?? 0} recorded donations — every entry carries a receipt and a balanced ledger posting.`}
      />
      <Card>
        <CardHeader
          title="All donations"
          action={
            <form action="/admin/giving/donations" className="flex items-center gap-2">
              <select
                name="fundId"
                defaultValue={params.fundId ?? ''}
                className="text-sm rounded-[var(--cc-radius)] border border-[var(--cc-border)] px-2.5 py-1.5"
              >
                <option value="">All funds</option>
                {funds.items.map((fund) => (
                  <option key={fund.id} value={fund.id}>
                    {fund.name}
                  </option>
                ))}
              </select>
              <button className="text-sm px-3 py-1.5 rounded-[var(--cc-radius)] bg-brand text-white">Filter</button>
            </form>
          }
        />
        <DataTable<DonationRow>
          rows={rows}
          rowKey={(row) => row.id}
          columns={[
            { key: 'date', header: 'Date', render: (row) => <span className="text-[var(--cc-text-muted)]">{row.donationDate}</span> },
            {
              key: 'donor',
              header: 'Donor',
              render: (row) => (row.donorFirstName ? `${row.donorFirstName} ${row.donorLastName ?? ''}` : 'Anonymous'),
            },
            { key: 'fund', header: 'Fund', render: (row) => row.fundName },
            { key: 'channel', header: 'Channel', render: (row) => row.channel.replace('_', ' ') },
            { key: 'receipt', header: 'Receipt', render: (row) => <span className="text-xs text-[var(--cc-text-subtle)]">{row.receiptNumber ?? '—'}</span> },
            { key: 'status', header: 'Status', render: (row) => <Badge tone={statusTone(row.status === 'completed' ? 'active' : row.status)}>{row.status}</Badge> },
            { key: 'amount', header: 'Amount', render: (row) => <span className="font-semibold tabular-nums">{formatMoney(toMinorUnits(row.amount))}</span> },
            { key: 'actions', header: '', render: (row) => <DonationActions donationId={row.id} status={row.status} /> },
          ]}
        />
        {result ? (
          <Pagination page={result.page} pageSize={result.pageSize} total={result.total} basePath="/admin/giving/donations" />
        ) : null}
      </Card>
    </div>
  );
}
