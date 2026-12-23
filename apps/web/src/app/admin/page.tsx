import { redirect } from 'next/navigation';
import { Building2, CalendarDays, Church, UserPlus, Users } from 'lucide-react';
import { getServerSession } from '@/lib/session';
import { serverApi } from '@/lib/server-api';
import { Badge, Card, CardHeader, DataTable, PageHeader, StatCard, statusTone } from '@church-connect/ui';

export const metadata = { title: 'Dashboard' };

export default async function AdminDashboard() {
  const session = await getServerSession();
  if (!session) redirect('/login?next=/admin');
  const api = await serverApi();

  let summary: Awaited<ReturnType<typeof api.dashboard.summary>> | null = null;
  try {
    summary = await api.dashboard.summary();
  } catch {
    summary = null;
  }

  if (!summary) {
    return (
      <Card className="p-10 text-center text-[var(--cc-text-muted)]">
        The dashboard is unavailable right now. Please refresh in a moment.
      </Card>
    );
  }

  return (
    <div>
      <PageHeader
        title={`Welcome, ${session.user.name.split(' ')[0]}`}
        description={`Administration overview for ${session.membership?.tenant.name}.`}
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Total people" value={summary.members.total} icon={<Users size={18} />} hint="All membership statuses" />
        <StatCard label="Active members" value={summary.members.byStatus['member'] ?? 0} icon={<Church size={18} />} />
        <StatCard label="New (30 days)" value={summary.members.newLast30Days} icon={<UserPlus size={18} />} hint="Records created recently" />
        <StatCard label="Branches" value={summary.branches.total} icon={<Building2 size={18} />} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Recent people" description="Latest additions to the register" />
          <DataTable
            rows={summary.members.recent}
            rowKey={(row) => row.id}
            columns={[
              { key: 'name', header: 'Name', render: (row) => <span className="font-medium">{row.name}</span> },
              { key: 'branch', header: 'Branch', render: (row) => row.branchName ?? '—' },
              { key: 'status', header: 'Status', render: (row) => <Badge tone={statusTone(row.status)}>{row.status.replace('_', ' ')}</Badge> },
            ]}
          />
        </Card>

        <Card>
          <CardHeader title="Weekly services" description="Active service schedule" />
          <ul className="divide-y divide-[var(--cc-border)]">
            {summary.services.upcoming.map((service) => (
              <li key={service.id} className="flex items-center justify-between px-5 py-3.5 text-sm">
                <div>
                  <p className="font-medium">{service.name}</p>
                  <p className="text-xs text-[var(--cc-text-muted)] flex items-center gap-1.5 mt-0.5">
                    <CalendarDays size={12} />
                    {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][service.dayOfWeek]} · {service.startTime.slice(0, 5)}
                    {service.branchName ? ` · ${service.branchName}` : ''}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <Card className="mt-6">
        <CardHeader title="Membership by status" description="Distribution across the register" />
        <div className="p-5 flex flex-wrap gap-3">
          {Object.entries(summary.members.byStatus).map(([status, count]) => (
            <div key={status} className="flex items-center gap-2 rounded-[var(--cc-radius)] border border-[var(--cc-border)] px-4 py-2.5">
              <Badge tone={statusTone(status)}>{status.replace('_', ' ')}</Badge>
              <span className="font-semibold tabular-nums">{count}</span>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
