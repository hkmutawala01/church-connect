import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getServerSession } from '@/lib/session';
import { serverApi } from '@/lib/server-api';
import { Card, CardHeader, DataTable, Pagination, PageHeader } from '@church-connect/ui';

export const metadata = { title: 'Families' };

export default async function FamiliesPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string }>;
}) {
  const session = await getServerSession();
  if (!session) redirect('/login?next=/admin/families');
  const api = await serverApi();
  const params = await searchParams;
  const page = Number(params.page ?? '1') || 1;

  const families = await api.families.list({ page, pageSize: 20 }).catch(() => null);

  return (
    <div>
      <PageHeader title="Families" description="Households and their relationships." />
      <Card>
        <CardHeader title={`${families?.total ?? 0} families`} />
        {families ? (
          <>
            <DataTable
              rows={families.items}
              rowKey={(row) => row.id}
              columns={[
                {
                  key: 'name',
                  header: 'Family',
                  render: (row) => (
                    <Link href={`/admin/families/${row.id}`} className="font-medium text-brand hover:underline">
                      {row.familyName}
                    </Link>
                  ),
                },
                { key: 'notes', header: 'Notes', render: (row) => <span className="text-[var(--cc-text-muted)]">{row.notes ?? '—'}</span> },
              ]}
            />
            <Pagination page={families.page} pageSize={families.pageSize} total={families.total} basePath="/admin/families" />
          </>
        ) : (
          <p className="p-8 text-center text-sm text-[var(--cc-text-muted)]">Families are unavailable right now.</p>
        )}
      </Card>
    </div>
  );
}
