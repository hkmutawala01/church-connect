import { redirect } from 'next/navigation';
import { Building2, Church, Users, Wallet } from 'lucide-react';
import { getServerSession } from '@/lib/session';
import { serverApi } from '@/lib/server-api';
import { Card, CardHeader, PageHeader, StatCard } from '@church-connect/ui';

export const metadata = { title: 'Platform overview' };

export default async function PlatformOverview() {
  const session = await getServerSession();
  if (!session) redirect('/login?next=/platform');
  const api = await serverApi();

  let overview: Awaited<ReturnType<typeof api.platform.overview>> | null = null;
  try {
    overview = await api.platform.overview();
  } catch {
    overview = null;
  }

  if (!overview) {
    return (
      <Card className="p-10 text-center text-[var(--cc-text-muted)]">
        Platform data is unavailable right now.
      </Card>
    );
  }

  return (
    <div>
      <PageHeader
        title="Platform overview"
        description="The multi-church control centre — tenants, subscriptions and usage."
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Churches" value={overview.tenants.total} icon={<Church size={18} />} hint={`${overview.tenants.active} active`} />
        <StatCard label="Pending onboarding" value={overview.tenants.pending} icon={<Building2 size={18} />} />
        <StatCard label="Suspended" value={overview.tenants.suspended} icon={<Users size={18} />} />
        <StatCard label="Members across churches" value={overview.members.total} icon={<Wallet size={18} />} hint="Aggregate via usage view" />
      </div>

      <Card className="mt-6">
        <CardHeader title="Subscription plans" description="Commercial product configuration" />
        <div className="p-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {overview.plans.map((plan) => (
            <div key={plan.id} className="rounded-[var(--cc-radius)] border border-[var(--cc-border)] p-4">
              <p className="font-semibold">{plan.name}</p>
              <p className="text-xs text-[var(--cc-text-muted)] mt-1">{plan.code}</p>
            </div>
          ))}
        </div>
      </Card>

      <Card className="mt-6">
        <CardHeader
          title="Data access note"
          description="Why this console cannot open church records"
        />
        <p className="px-5 py-4 text-sm text-[var(--cc-text-muted)]">
          The platform operator sees registry data and usage aggregates only. Member records,
          giving histories and pastoral cases are protected by row-level security and are not
          accessible from platform accounts — by database policy, not just by UI.
        </p>
      </Card>
    </div>
  );
}
