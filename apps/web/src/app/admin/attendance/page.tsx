import Link from 'next/link';
import { redirect } from 'next/navigation';
import { CalendarCheck, ClipboardList, TrendingUp } from 'lucide-react';
import { getServerSession } from '@/lib/session';
import { serverApi } from '@/lib/server-api';
import { buttonClasses, Card, CardHeader, DataTable, PageHeader, StatCard } from '@church-connect/ui';

export const metadata = { title: 'Attendance' };

export default async function AttendancePage() {
  const session = await getServerSession();
  if (!session) redirect('/login?next=/admin/attendance');
  const api = await serverApi();

  const sessions = await api.attendance.sessions().catch(() => null);
  const trends = await api.attendance.trends().catch(() => null);

  // Simple inline sparkline data: latest service totals.
  const mainTrend = trends?.services[0];

  return (
    <div>
      <PageHeader
        title="Attendance"
        description="Record services, capture check-ins and watch the trend."
        actions={
          <a href="/admin/attendance/record" className={buttonClasses('primary')}>
            Take attendance
          </a>
        }
      />

      <div className="grid gap-4 sm:grid-cols-3 mb-6">
        <StatCard label="Sessions recorded" value={sessions?.items.length ?? 0} icon={<ClipboardList size={20} />} tone="info" />
        <StatCard
          label="Latest total"
          value={mainTrend?.sessions.length ? mainTrend.sessions[mainTrend.sessions.length - 1].total : '—'}
          icon={<TrendingUp size={20} />}
          tone="success"
        />
        <StatCard label="Services tracked" value={trends?.services.length ?? 0} icon={<CalendarCheck size={20} />} tone="brand" />
      </div>

      {mainTrend && mainTrend.sessions.length > 1 ? (
        <Card className="mb-6 p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="font-semibold">{mainTrend.name} — attendance trend</h3>
              <p className="text-xs text-[var(--cc-text-muted)]">
                Latest {mainTrend.sessions.length} sessions (members + headcounts)
              </p>
            </div>
            <p className="text-3xl font-semibold tabular-nums text-brand">
              {mainTrend.sessions[mainTrend.sessions.length - 1].total}
            </p>
          </div>
          <div className="flex items-end gap-2 h-40 pt-4">
            {mainTrend.sessions.map((point, idx) => {
              const max = Math.max(1, ...mainTrend.sessions.map((s) => s.total));
              const height = Math.max(8, Math.round((point.total / max) * 100));
              return (
                <div
                  key={point.sessionDate}
                  className="group flex-1 h-full flex flex-col justify-end items-center gap-1.5"
                  title={`${point.sessionDate}: ${point.total}`}
                >
                  <span className="text-[11px] font-semibold tabular-nums text-[var(--cc-text-muted)] opacity-0 group-hover:opacity-100 transition-opacity">
                    {point.total}
                  </span>
                  <div
                    className="cc-bar w-full rounded-t-md bg-gradient-to-t from-brand to-blue-500 shadow-sm group-hover:from-brand-2 group-hover:to-blue-400 transition-colors"
                    style={{ height: `${height}%`, animationDelay: `${idx * 45}ms` }}
                  />
                  <span className="text-[10px] text-[var(--cc-text-subtle)] shrink-0">{point.sessionDate.slice(5)}</span>
                </div>
              );
            })}
          </div>
        </Card>
      ) : null}

      <Card>
        <CardHeader title="Recent sessions" description="The latest 52 recorded services" />
        <DataTable
          rows={sessions?.items ?? []}
          rowKey={(row) => row.id}
          columns={[
            {
              key: 'date',
              header: 'Date',
              render: (row) => (
                <Link href={`/admin/attendance/${row.id}`} className="font-medium text-brand hover:underline">
                  {row.sessionDate}
                </Link>
              ),
            },
            { key: 'service', header: 'Service', render: (row) => row.serviceName },
            { key: 'recorded', header: 'Members', render: (row) => <span className="tabular-nums">{row.recordedCount}</span> },
            { key: 'headcount', header: 'Headcounts', render: (row) => <span className="tabular-nums">{row.headcountTotal}</span> },
            {
              key: 'total',
              header: 'Total',
              render: (row) => <span className="font-semibold tabular-nums">{row.recordedCount + row.headcountTotal}</span>,
            },
          ]}
        />
      </Card>
    </div>
  );
}
