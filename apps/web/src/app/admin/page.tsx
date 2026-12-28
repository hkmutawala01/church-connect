import { redirect } from 'next/navigation';
import {
  Building2,
  CalendarCheck,
  CalendarDays,
  Church,
  HandCoins,
  Megaphone,
  Plus,
  UserPlus,
  Users,
} from 'lucide-react';
import { getServerSession } from '@/lib/session';
import { serverApi } from '@/lib/server-api';
import { Badge, Card, CardHeader, DataTable, PageHeader, StatCard, statusTone } from '@church-connect/ui';
import { ChartLegend, Delta, DonutChart, LineChart, SERIES } from '@/components/charts';

export const metadata = { title: 'Dashboard' };

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatMoney(value: string | number): string {
  return new Intl.NumberFormat('en-KE', { maximumFractionDigits: 0 }).format(Number(value));
}

function compactMoney(value: string | number): string {
  const n = Number(value);
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${Math.round(n / 1000)}K`;
  return String(n);
}

export default async function AdminDashboard() {
  const session = await getServerSession();
  if (!session) redirect('/login?next=/admin');
  const api = await serverApi();

  const canSeeGiving = session.permissions.includes('giving:read');

  const [summary, giving] = await Promise.all([
    api.dashboard.summary().catch(() => null),
    canSeeGiving ? api.dashboard.giving().catch(() => null) : Promise.resolve(null),
  ]);

  if (!summary) {
    return (
      <Card className="p-10 text-center text-[var(--cc-text-muted)]">
        The dashboard is unavailable right now. Please refresh in a moment.
      </Card>
    );
  }

  const weekLabel = (iso: string) => {
    const d = new Date(`${iso}T00:00:00Z`);
    return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
  };

  const followupTotal =
    summary.followups.visitorsPending + summary.followups.openPastoralCases + summary.followups.openWelfareCases;

  const quickActions = [
    { label: 'Add Member', href: '/admin/members/new', icon: <Plus size={16} /> },
    { label: 'Record Attendance', href: '/admin/attendance/record', icon: <CalendarCheck size={16} /> },
    { label: 'Create Event', href: '/admin/events', icon: <CalendarDays size={16} /> },
    { label: 'Send Announcement', href: '/admin/comms', icon: <Megaphone size={16} /> },
    { label: 'Giving & Finance', href: '/admin/giving', icon: <HandCoins size={16} /> },
    { label: 'View Reports', href: '/admin/analytics', icon: <Users size={16} /> },
  ];

  return (
    <div>
      <PageHeader
        title="Dashboard"
        description={`Welcome back! Here's what's happening at ${session.membership?.tenant.name ?? 'your church'}.`}
        actions={<Badge tone="brand">Last 30 days</Badge>}
      />

      {/* KPI row */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Total Members"
          value={formatMoney(summary.members.total)}
          icon={<Users size={20} />}
          tone="brand"
          hint={summary.members.newMembersDeltaPct == null ? undefined : <Delta pct={summary.members.newMembersDeltaPct} />}
        />
        <StatCard
          label="New Visitors"
          value={summary.members.newVisitors30Days}
          icon={<UserPlus size={20} />}
          tone="info"
          hint={<span className="text-xs text-[var(--cc-text-subtle)]">last 30 days</span>}
        />
        <StatCard
          label="New Members"
          value={summary.members.newLast30Days}
          icon={<Church size={20} />}
          tone="success"
          hint={summary.members.newMembersDeltaPct == null ? undefined : <Delta pct={summary.members.newMembersDeltaPct} />}
        />
        {canSeeGiving && giving ? (
          <StatCard
            label={`Total Giving (${giving.currency})`}
            value={formatMoney(giving.totalLast30Days)}
            icon={<HandCoins size={20} />}
            tone="warning"
            hint={giving.deltaPct == null ? undefined : <Delta pct={giving.deltaPct} />}
          />
        ) : (
          <StatCard label="Branches" value={summary.branches.total} icon={<Building2 size={20} />} tone="purple" />
        )}
      </div>

      {/* Attendance trend + giving distribution */}
      <div className="mt-6 grid gap-6 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <CardHeader
            title="Attendance Trend"
            description="Weekly headcounts across all services"
            action={
              <span className="inline-flex items-center gap-1.5 rounded-full bg-brand/10 px-3 py-1 text-xs font-semibold text-brand">
                {formatMoney(summary.attendance.thisWeek)} this week
                {summary.attendance.deltaPct != null ? <Delta pct={summary.attendance.deltaPct} /> : null}
              </span>
            }
          />
          <div className="p-5">
            {summary.attendance.weekly.length > 1 ? (
              <>
                <LineChart
                  labels={summary.attendance.weekly.map((w) => weekLabel(w.weekStart))}
                  series={[
                    {
                      label: 'Attendance',
                      color: SERIES[0],
                      points: summary.attendance.weekly.map((w) => w.attendees),
                    },
                  ]}
                  formatValue={(v) => formatMoney(v)}
                />
                <div className="mt-3">
                  <ChartLegend items={[{ label: 'Attendance (last 8 weeks)', color: SERIES[0] }]} />
                </div>
              </>
            ) : (
              <p className="py-10 text-center text-sm text-[var(--cc-text-muted)]">
                No attendance recorded yet — record a session to see the trend.
              </p>
            )}
          </div>
        </Card>

        {canSeeGiving && giving ? (
          <Card className="lg:col-span-2">
            <CardHeader title="Giving by Fund" description="Completed donations, last 30 days" />
            <div className="p-5">
              {giving.byFund.length > 0 ? (
                <DonutChart
                  segments={giving.byFund.map((f, i) => ({
                    label: f.fundName,
                    value: Number(f.total),
                    pct: f.pct,
                    color: SERIES[i % SERIES.length],
                  }))}
                  centerLabel={giving.currency}
                  centerValue={compactMoney(giving.totalLast30Days)}
                />
              ) : (
                <p className="py-10 text-center text-sm text-[var(--cc-text-muted)]">No completed donations yet.</p>
              )}
            </div>
          </Card>
        ) : (
          <Card className="lg:col-span-2">
            <CardHeader title="Weekly services" description="Active service schedule" />
            <ul className="divide-y divide-[var(--cc-border)]">
              {summary.services.upcoming.map((service) => (
                <li key={service.id} className="flex items-center justify-between px-5 py-3.5 text-sm">
                  <div>
                    <p className="font-medium">{service.name}</p>
                    <p className="text-xs text-[var(--cc-text-muted)] flex items-center gap-1.5 mt-0.5">
                      <CalendarDays size={12} />
                      {DAY_NAMES[service.dayOfWeek]} · {service.startTime.slice(0, 5)}
                      {service.branchName ? ` · ${service.branchName}` : ''}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>

      {/* Follow-up alert */}
      {followupTotal > 0 ? (
        <a
          href="/admin/visitors"
          className="mt-6 flex items-center justify-between gap-4 rounded-[var(--cc-radius-lg)] border border-[var(--cc-warning)]/40 bg-[var(--cc-warning-bg)] px-5 py-4 transition hover:shadow-[var(--cc-shadow)]"
        >
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--cc-warning)]/15 text-[var(--cc-warning)]">
              <Megaphone size={16} />
            </span>
            <div>
              <p className="text-sm font-semibold text-[var(--cc-text)]">
                {followupTotal} pending follow-up{followupTotal === 1 ? '' : 's'}
              </p>
              <p className="text-xs text-[var(--cc-text-muted)]">
                {summary.followups.visitorsPending} visitor follow-up{summary.followups.visitorsPending === 1 ? '' : 's'} ·{' '}
                {summary.followups.openPastoralCases} pastoral case{summary.followups.openPastoralCases === 1 ? '' : 's'} ·{' '}
                {summary.followups.openWelfareCases} welfare case{summary.followups.openWelfareCases === 1 ? '' : 's'}
              </p>
            </div>
          </div>
          <span className="text-sm font-medium text-brand whitespace-nowrap">View details →</span>
        </a>
      ) : null}

      {/* Events + quick actions */}
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader
            title="Upcoming Events"
            description="Next on the church calendar"
            action={<a href="/admin/events" className="text-sm font-medium text-brand">View all →</a>}
          />
          {summary.events.length > 0 ? (
            <ul className="divide-y divide-[var(--cc-border)]">
              {summary.events.map((event) => {
                const d = new Date(event.startsAt);
                return (
                  <li key={event.id} className="flex items-center gap-4 px-5 py-3.5">
                    <div className="flex h-11 w-11 flex-col items-center justify-center rounded-[var(--cc-radius)] bg-brand/10 text-brand">
                      <span className="text-[10px] font-bold uppercase leading-none">
                        {MONTHS[d.getMonth()]}
                      </span>
                      <span className="text-base font-bold leading-tight">{d.getDate()}</span>
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="truncate text-sm font-medium">{event.title}</p>
                      <p className="text-xs text-[var(--cc-text-muted)]">
                        {DAY_NAMES[d.getDay()]} · {d.toLocaleTimeString('en-KE', { hour: '2-digit', minute: '2-digit' })}
                        {event.location ? ` · ${event.location}` : ''}
                      </p>
                    </div>
                    <Badge tone="info">{event.category.replace('_', ' ')}</Badge>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="px-5 py-10 text-center text-sm text-[var(--cc-text-muted)]">No upcoming events.</p>
          )}
        </Card>

        <Card>
          <CardHeader title="Quick Actions" description="Common administrative tasks" />
          <div className="grid grid-cols-2 gap-3 p-5 sm:grid-cols-3">
            {quickActions.map((action) => (
              <a
                key={action.label}
                href={action.href}
                className="flex flex-col items-start gap-2 rounded-[var(--cc-radius)] border border-[var(--cc-border)] p-3.5 transition hover:border-brand/40 hover:bg-brand/5"
              >
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand/10 text-brand">
                  {action.icon}
                </span>
                <span className="text-sm font-medium text-[var(--cc-text)]">{action.label}</span>
              </a>
            ))}
          </div>
        </Card>
      </div>

      {/* Recent people */}
      <Card className="mt-6">
        <CardHeader
          title="Recent people"
          description="Latest additions to the register"
          action={<a href="/admin/members" className="text-sm font-medium text-brand">View all →</a>}
        />
        <DataTable
          rows={summary.members.recent}
          rowKey={(row) => row.id}
          columns={[
            { key: 'name', header: 'Name', render: (row) => <span className="font-medium">{row.name}</span> },
            { key: 'branch', header: 'Branch', render: (row) => row.branchName ?? '—' },
            {
              key: 'status',
              header: 'Status',
              render: (row) => <Badge tone={statusTone(row.status)}>{row.status.replace('_', ' ')}</Badge>,
            },
          ]}
        />
      </Card>
    </div>
  );
}
