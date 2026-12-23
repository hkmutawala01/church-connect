import { redirect } from 'next/navigation';
import { getServerSession } from '@/lib/session';
import { serverApi } from '@/lib/server-api';
import Link from 'next/link';
import { createApiClient } from '@church-connect/api-client';
import { Badge, Card, CardHeader, DataTable, PageHeader, Pagination, statusTone } from '@church-connect/ui';

export const metadata = { title: 'Churches' };

type TenantListResult = Awaited<ReturnType<ReturnType<typeof createApiClient>['platform']['tenants']>>;
type TenantRow = TenantListResult['items'][number];

export default async function PlatformTenantsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; page?: string }>;
}) {
  const session = await getServerSession();
  if (!session) redirect('/login?next=/platform/tenants');
  const api = await serverApi();
  const params = await searchParams;
  const page = Number(params.page ?? '1') || 1;

  let result: TenantListResult | null = null;
  try {
    result = await api.platform.tenants({ q: params.q, page, pageSize: 20 });
  } catch {
    result = null;
  }

  return (
    <div>
      <PageHeader
        title="Churches"
        description="Every tenant on the platform — registry, subscription and usage."
      />

      <Card>
        <CardHeader title={`${result?.total ?? 0} tenants`} description="Usage counts come from an aggregate view — never member rows" />
        {result ? (
          <>
            <DataTable<TenantRow>
              rows={result.items}
              rowKey={(row) => row.id}
              columns={[
                {
                  key: 'name',
                  header: 'Church',
                  render: (row) => (
                    <Link href={`/platform/tenants/${row.id}`} className="hover:underline">
                      <p className="font-medium">{row.name}</p>
                      <p className="text-xs text-[var(--cc-text-muted)]">{row.slug}</p>
                    </Link>
                  ),
                },
                {
                  key: 'status',
                  header: 'Status',
                  render: (row) => <Badge tone={statusTone(row.status)}>{row.status}</Badge>,
                },
                {
                  key: 'subscription',
                  header: 'Subscription',
                  render: (row) =>
                    row.subscription ? (
                      <div>
                        <p className="font-medium">{row.subscription.plan}</p>
                        <Badge tone={statusTone(row.subscription.status)}>{row.subscription.status}</Badge>
                      </div>
                    ) : (
                      <span className="text-[var(--cc-text-subtle)]">—</span>
                    ),
                },
                { key: 'members', header: 'Members', render: (row) => <span className="tabular-nums">{row.memberCount}</span> },
                { key: 'branches', header: 'Branches', render: (row) => <span className="tabular-nums">{row.branchCount}</span> },
                { key: 'region', header: 'Region', render: (row) => <span className="text-[var(--cc-text-muted)]">{row.country ?? '—'} · {row.currency}</span> },
              ]}
            />
            <Pagination page={result.page} pageSize={result.pageSize} total={result.total} basePath="/platform/tenants" />
          </>
        ) : (
          <p className="p-8 text-center text-sm text-[var(--cc-text-muted)]">Platform data is unavailable right now.</p>
        )}
      </Card>
    </div>
  );
}
