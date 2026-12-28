import Link from 'next/link';
import { redirect } from 'next/navigation';
import { HeartHandshake, Layers, Users } from 'lucide-react';
import { getServerSession } from '@/lib/session';
import { serverApi } from '@/lib/server-api';
import { Badge, Card, CardHeader, HeroBanner, PageHeader, StatCard } from '@church-connect/ui';

export const metadata = { title: 'Analytics' };

interface AnalyticsData {
  memberGrowth: { month: string; joined: number }[];
  memberStatus: { status: string; count: number }[];
  givingTrend: { month: string; total: string; donations: number }[];
  attendanceTrend: { month: string; sessions: number; attendees: number }[];
  engagement: { group_members: number; ministry_members: number; volunteers: number };
}

function BarChart({ title, series, format }: { title: string; series: { label: string; value: number }[]; format?: (v: number) => string }) {
  const max = Math.max(1, ...series.map((s) => s.value));
  return (
    <Card>
      <CardHeader title={title} />
      <div className="p-5 space-y-2">
        {series.length === 0 ? (
          <p className="text-sm text-[var(--cc-text-muted)]">No data yet.</p>
        ) : (
          series.map((s) => (
            <div key={s.label} className="flex items-center gap-3 text-sm">
              <span className="w-16 text-xs text-[var(--cc-text-muted)] font-mono">{s.label}</span>
              <div className="flex-1 h-5 rounded bg-[var(--cc-muted)] overflow-hidden">
                <div
                  className="h-full rounded"
                  style={{ width: `${Math.max(4, (s.value / max) * 100)}%`, background: 'var(--tenant-accent)' }}
                />
              </div>
              <span className="w-24 text-right font-semibold">{format ? format(s.value) : s.value}</span>
            </div>
          ))
        )}
      </div>
    </Card>
  );
}

export default async function AnalyticsPage() {
  const session = await getServerSession();
  if (!session) redirect('/login?next=/admin/analytics');
  const api = await serverApi();
  const data = await api.analytics.overview().catch(() => null);

  if (!data) {
    return (
      <div>
        <PageHeader title="Analytics" description="Church trends and engagement." />
        <Card>
          <div className="p-6 text-sm text-[var(--cc-text-muted)]">Analytics data is not available right now.</div>
        </Card>
      </div>
    );
  }

  const analytics = data as AnalyticsData;

  return (
    <div>
      <HeroBanner
        title="Analytics Dashboard"
        description="Aggregated, permission-gated trends. Individual records stay restricted."
        actions={
          <Link
            href="/admin/reports"
            className="inline-flex items-center rounded-[var(--cc-radius)] bg-white/15 hover:bg-white/25 px-3 py-1.5 text-xs font-medium text-white transition"
          >
            Export CSVs
          </Link>
        }
        meta={
          <>
            <span>{analytics.memberGrowth.length} months membership data</span>
            <span>{analytics.givingTrend.length} months giving data</span>
            <span>{analytics.attendanceTrend.length} months attendance data</span>
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-3 mb-6">
        <StatCard label="In small groups" value={analytics.engagement.group_members} icon={<Users size={20} />} tone="info" />
        <StatCard label="In ministries" value={analytics.engagement.ministry_members} icon={<Layers size={20} />} tone="purple" />
        <StatCard label="Volunteers" value={analytics.engagement.volunteers} icon={<HeartHandshake size={20} />} tone="success" />
      </div>

      <div className="grid gap-6 lg:grid-cols-3 mb-6">
        <Card>
          <CardHeader title="Engagement" />
          <div className="p-5 grid grid-cols-3 gap-4 text-center">
            <div>
              <p className="text-2xl font-bold">{analytics.engagement.group_members}</p>
              <p className="text-xs text-[var(--cc-text-muted)] mt-1">In small groups</p>
            </div>
            <div>
              <p className="text-2xl font-bold">{analytics.engagement.ministry_members}</p>
              <p className="text-xs text-[var(--cc-text-muted)] mt-1">In ministries</p>
            </div>
            <div>
              <p className="text-2xl font-bold">{analytics.engagement.volunteers}</p>
              <p className="text-xs text-[var(--cc-text-muted)] mt-1">Volunteers</p>
            </div>
          </div>
        </Card>
        <Card>
          <CardHeader title="Membership mix" />
          <div className="p-5 flex flex-wrap gap-2">
            {analytics.memberStatus.map((s) => (
              <Badge key={s.status} tone={s.status === 'member' ? 'success' : s.status === 'visitor' ? 'warning' : 'neutral'}>
                {s.status.replace(/_/g, ' ')}: {s.count}
              </Badge>
            ))}
          </div>
        </Card>
        <Card>
          <CardHeader title="Data coverage" />
          <div className="p-5 text-sm space-y-1 text-[var(--cc-text-muted)]">
            <p>{analytics.memberGrowth.length} months of membership data</p>
            <p>{analytics.givingTrend.length} months of giving data</p>
            <p>{analytics.attendanceTrend.length} months of attendance data</p>
          </div>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <BarChart
          title="New members per month"
          series={analytics.memberGrowth.map((g) => ({ label: g.month.slice(2), value: g.joined }))}
        />
        <BarChart
          title="Giving per month (KES)"
          series={analytics.givingTrend.map((g) => ({ label: g.month.slice(2), value: Number(g.total) }))}
          format={(v) => v.toLocaleString('en-KE')}
        />
        <BarChart
          title="Attendance (headcount) per month"
          series={analytics.attendanceTrend.map((a) => ({ label: a.month.slice(2), value: a.attendees }))}
        />
        <Card>
          <CardHeader title="Sessions held per month" />
          <div className="p-5">
            <BarChartInline items={analytics.attendanceTrend.map((a) => ({ label: a.month.slice(2), value: a.sessions }))} />
          </div>
        </Card>
      </div>
    </div>
  );
}

function BarChartInline({ items }: { items: { label: string; value: number }[] }) {
  const max = Math.max(1, ...items.map((i) => i.value));
  if (items.length === 0) return <p className="text-sm text-[var(--cc-text-muted)]">No sessions recorded yet.</p>;
  return (
    <div className="flex items-end gap-2 h-32">
      {items.map((i) => (
        <div key={i.label} className="flex-1 flex flex-col items-center gap-1">
          <div
            className="w-full rounded-t"
            style={{ height: `${Math.max(6, (i.value / max) * 100)}%`, background: 'var(--tenant-accent)' }}
            title={`${i.label}: ${i.value}`}
          />
          <span className="text-[10px] text-[var(--cc-text-muted)] font-mono">{i.label}</span>
        </div>
      ))}
    </div>
  );
}
