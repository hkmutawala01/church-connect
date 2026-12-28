import { redirect } from 'next/navigation';
import { Activity, Building2, CheckCircle2, Church, Wallet } from 'lucide-react';
import { getServerSession } from '@/lib/session';
import { serverApi } from '@/lib/server-api';
import { Badge, Card, CardHeader, PageHeader, StatCard, statusTone } from '@church-connect/ui';
import { ChartLegend, DonutChart, LineChart, SERIES } from '@/components/charts';

export const metadata = { title: 'Platform overview' };

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatMoney(value: string | number): string {
  return new Intl.NumberFormat('en-KE', { maximumFractionDigits: 0 }).format(Number(value));
}

function formatUptime(seconds: number): string {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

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

  const revenueLabel = (month: string) => MONTHS[Number(month.slice(5, 7)) - 1];

  return (
    <div>
      <PageHeader
        title="Platform Overview"
        description="Manage and grow the Church Connect platform."
        actions={<Badge tone="brand">{session.user.name}</Badge>}
      />

      {/* KPI row */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Total Churches"
          value={overview.tenants.total}
          icon={<Church size={20} />}
          tone="brand"
          hint={<span className="text-xs text-[var(--cc-text-subtle)]">{overview.tenants.active} active</span>}
        />
        <StatCard
          label="Active Churches"
          value={overview.tenants.active}
          icon={<CheckCircle2 size={20} />}
          tone="success"
          hint={<span className="text-xs text-[var(--cc-text-subtle)]">serving now</span>}
        />
        <StatCard
          label="Pending Onboarding"
          value={overview.tenants.pending}
          icon={<Building2 size={20} />}
          tone="warning"
          hint={<span className="text-xs text-[var(--cc-text-subtle)]">awaiting approval</span>}
        />
        <StatCard
          label={`MRR (${overview.mrr.currency})`}
          value={formatMoney(overview.mrr.total)}
          icon={<Wallet size={20} />}
          tone="info"
          hint={
            <span className="text-xs text-[var(--cc-text-subtle)]">
              {overview.mrr.activeSubscriptions} subscription{overview.mrr.activeSubscriptions === 1 ? '' : 's'}
            </span>
          }
        />
      </div>

      {/* Revenue trend + plan distribution */}
      <div className="mt-6 grid gap-6 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <CardHeader
            title="Revenue Trend"
            description="Plan-based monthly run rate (last 12 months)"
          />
          <div className="p-5">
            <LineChart
              labels={overview.revenueTrend.map((r) => revenueLabel(r.month))}
              series={[
                {
                  label: 'MRR',
                  color: SERIES[0],
                  points: overview.revenueTrend.map((r) => Number(r.total)),
                },
              ]}
              formatValue={(v) => (v >= 1_000_000 ? `${(v / 1_000_000).toFixed(1)}M` : v >= 1000 ? `${Math.round(v / 1000)}K` : String(v))}
            />
            <div className="mt-3">
              <ChartLegend items={[{ label: 'MRR (KES)', color: SERIES[0] }]} />
            </div>
          </div>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader title="Subscription Plans" description="Live subscriptions by plan" />
          <div className="p-5">
            {overview.plansDistribution.some((p) => p.count > 0) ? (
              <DonutChart
                segments={overview.plansDistribution
                  .filter((p) => p.count > 0)
                  .map((p, i) => ({ label: p.planName, value: p.count, pct: p.pct, color: SERIES[i % SERIES.length] }))}
                centerLabel="churches"
                centerValue={String(overview.mrr.activeSubscriptions)}
              />
            ) : (
              <p className="py-10 text-center text-sm text-[var(--cc-text-muted)]">No live subscriptions yet.</p>
            )}
          </div>
        </Card>
      </div>

      {/* Recent tenants + system health */}
      <div className="mt-6 grid gap-6 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <CardHeader
            title="Recent Tenants"
            description="Newest churches on the platform"
            action={<a href="/platform/tenants" className="text-sm font-medium text-brand">View all →</a>}
          />
          <ul className="divide-y divide-[var(--cc-border)]">
            {overview.recentTenants.map((tenant) => (
              <li key={tenant.id} className="flex items-center gap-4 px-5 py-3.5">
                <span className="flex h-10 w-10 flex-none items-center justify-center rounded-full bg-brand/10 text-brand">
                  <Church size={16} />
                </span>
                <div className="flex-1 min-w-0">
                  <a href={`/platform/tenants/${tenant.id}`} className="text-sm font-medium text-[var(--cc-text)] hover:text-brand">
                    {tenant.name}
                  </a>
                  <p className="text-xs text-[var(--cc-text-muted)]">
                    {tenant.memberCount} member{tenant.memberCount === 1 ? '' : 's'}
                    {tenant.planName ? ` · ${tenant.planName} plan` : ''}
                  </p>
                </div>
                <Badge tone={statusTone(tenant.status)}>{tenant.status}</Badge>
              </li>
            ))}
          </ul>
        </Card>

        <div className="lg:col-span-2 space-y-6">
          <Card>
            <CardHeader title="System Health" description="Live platform status" />
            <div className="p-5">
              <div className="flex items-center gap-3 rounded-[var(--cc-radius)] border border-[var(--cc-success)]/30 bg-[var(--cc-success-bg)] px-4 py-3">
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--cc-success)]/15 text-[var(--cc-success)]">
                  <Activity size={16} />
                </span>
                <div>
                  <p className="text-sm font-semibold text-[var(--cc-success)]">All Systems Operational</p>
                  <p className="text-xs text-[var(--cc-text-muted)]">
                    API uptime {formatUptime(overview.systemHealth.apiUptimeSeconds)}
                  </p>
                </div>
              </div>
              <ul className="mt-4 space-y-2 text-sm">
                <li className="flex items-center justify-between">
                  <span className="text-[var(--cc-text-muted)]">Database</span>
                  <Badge tone="success">operational</Badge>
                </li>
                <li className="flex items-center justify-between">
                  <span className="text-[var(--cc-text-muted)]">API</span>
                  <Badge tone="success">operational</Badge>
                </li>
                <li className="flex items-center justify-between">
                  <span className="text-[var(--cc-text-muted)]">Members across churches</span>
                  <span className="font-semibold tabular-nums">{formatMoney(overview.members.total)}</span>
                </li>
              </ul>
            </div>
          </Card>

          <Card>
            <CardHeader title="Data access note" description="Why this console cannot open church records" />
            <p className="px-5 py-4 text-xs text-[var(--cc-text-muted)]">
              The platform operator sees registry data and usage aggregates only. Member records, giving histories
              and pastoral cases are protected by row-level security — by database policy, not just by UI.
            </p>
          </Card>
        </div>
      </div>

      {/* Plan catalog */}
      <Card className="mt-6">
        <CardHeader title="Plan catalog" description="Commercial product configuration" />
        <div className="p-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {overview.plans.map((plan) => (
            <div key={plan.id} className="rounded-[var(--cc-radius)] border border-[var(--cc-border)] p-4">
              <p className="font-semibold">{plan.name}</p>
              <p className="text-xs text-[var(--cc-text-muted)] mt-1">
                {Number(plan.monthlyPrice) === 0 ? 'Free' : `${plan.currency} ${formatMoney(plan.monthlyPrice)}/month`}
              </p>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
