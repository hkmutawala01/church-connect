import { redirect } from 'next/navigation';
import { getServerSession } from '@/lib/session';
import { serverApi } from '@/lib/server-api';
import { Badge, Card, CardHeader, DataTable, PageHeader } from '@church-connect/ui';

export const metadata = { title: 'Subscription plans' };

interface PlanRow {
  id: string;
  code: string;
  name: string;
  priceMonthly: string;
  currency: string;
  maxMembers: number | null;
  features: string[] | null;
  isActive: boolean;
  subscribers: number;
}

export default async function PlatformPlansPage() {
  const session = await getServerSession();
  if (!session) redirect('/login?next=/platform/plans');
  const api = await serverApi();
  const plans = await api.platform.plans().catch(() => ({ items: [] as PlanRow[] }));

  return (
    <div>
      <PageHeader
        title="Subscription plans"
        description="The commercial plan catalog. Plan changes are audit-logged per church."
      />
      <Card>
        <CardHeader title={`${plans.items.length} plans`} description="Entitlements are configurable, not hardcoded" />
        <DataTable<PlanRow>
          rows={plans.items}
          rowKey={(row) => row.id}
          columns={[
            { key: 'name', header: 'Plan', render: (row) => <span className="font-medium">{row.name}</span> },
            { key: 'code', header: 'Code', render: (row) => <span className="font-mono text-sm">{row.code}</span> },
            {
              key: 'price',
              header: 'Price / month',
              render: (row) => `${row.currency} ${Number(row.priceMonthly).toLocaleString('en-KE')}`,
            },
            { key: 'members', header: 'Member limit', render: (row) => (row.maxMembers ? row.maxMembers.toLocaleString() : 'Unlimited') },
            {
              key: 'features',
              header: 'Features',
              render: (row) => (
                <span className="text-xs text-[var(--cc-text-muted)]">
                  {(row.features ?? []).slice(0, 3).join(' · ') || '—'}
                </span>
              ),
            },
            { key: 'subscribers', header: 'Active churches', render: (row) => row.subscribers },
            {
              key: 'status',
              header: 'Status',
              render: (row) => <Badge tone={row.isActive ? 'success' : 'neutral'}>{row.isActive ? 'active' : 'retired'}</Badge>,
            },
          ]}
        />
      </Card>
    </div>
  );
}
