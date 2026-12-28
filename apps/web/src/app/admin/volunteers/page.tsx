import { redirect } from 'next/navigation';
import { CalendarClock, UserCheck, Users } from 'lucide-react';
import { getServerSession } from '@/lib/session';
import { serverApi } from '@/lib/server-api';
import { Badge, Card, CardHeader, DataTable, EmptyState, PageHeader, StatCard, statusTone } from '@church-connect/ui';

export const metadata = { title: 'Volunteers' };

export default async function VolunteersPage() {
  const session = await getServerSession();
  if (!session) redirect('/login?next=/admin/volunteers');
  const api = await serverApi();

  const [volunteers, shifts] = await Promise.all([
    api.volunteers.list().catch(() => ({ items: [] })),
    api.volunteers.shifts().catch(() => ({ items: [] })),
  ]);

  return (
    <div>
      <PageHeader
        title="Volunteers"
        description="The serving heart of the church — enlist people from their member records and schedule their shifts."
      />

      <div className="grid gap-4 sm:grid-cols-3 mb-6">
        <StatCard label="Total volunteers" value={volunteers.items.length} icon={<Users size={20} />} tone="info" />
        <StatCard label="Active" value={volunteers.items.filter((v) => v.status === 'active').length} icon={<UserCheck size={20} />} tone="success" />
        <StatCard label="Upcoming shifts" value={shifts.items.length} icon={<CalendarClock size={20} />} tone="warning" />
      </div>

      <Card>
        <CardHeader title={`Volunteer directory (${volunteers.items.length})`} />
        <DataTable
          rows={volunteers.items}
          rowKey={(row) => row.id}
          columns={[
            {
              key: 'name',
              header: 'Volunteer',
              render: (row) => (
                <a href={`/admin/members/${row.memberId}`} className="font-medium text-brand hover:underline">
                  {row.firstName} {row.lastName}
                </a>
              ),
            },
            { key: 'phone', header: 'Phone', render: (row) => <span className="text-[var(--cc-text-muted)]">{row.phone ?? '—'}</span> },
            {
              key: 'skills',
              header: 'Skills',
              render: (row) => (
                <div className="flex flex-wrap gap-1">
                  {(row.skills ?? []).map((skill) => (
                    <Badge key={skill} tone="neutral">{skill.replace('_', ' ')}</Badge>
                  ))}
                </div>
              ),
            },
            { key: 'status', header: 'Status', render: (row) => <Badge tone={statusTone(row.status)}>{row.status}</Badge> },
          ]}
        />
      </Card>

      <Card className="mt-6">
        <CardHeader
          title={`Upcoming shifts (${shifts.items.length})`}
          description="Serving slots at upcoming events, with assigned volunteers"
        />
        {shifts.items.length > 0 ? (
          <ul className="divide-y divide-[var(--cc-border)]">
            {shifts.items.map((shift) => {
              const d = new Date(shift.startsAt);
              const full = shift.capacity != null && shift.assigned >= shift.capacity;
              return (
                <li key={shift.id} className="flex items-center gap-4 px-5 py-3.5">
                  <span className="flex h-10 w-10 flex-none items-center justify-center rounded-full bg-brand/10 text-brand">
                    <CalendarClock size={16} />
                  </span>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium">
                      {shift.name}
                      {shift.eventTitle ? <span className="text-[var(--cc-text-muted)] font-normal"> · {shift.eventTitle}</span> : null}
                    </p>
                    <p className="text-xs text-[var(--cc-text-muted)] mt-0.5">
                      {d.toLocaleDateString('en-KE', { weekday: 'short', day: 'numeric', month: 'short' })} ·{' '}
                      {d.toLocaleTimeString('en-KE', { hour: '2-digit', minute: '2-digit' })}
                      {shift.assignedVolunteers ? ` · ${shift.assignedVolunteers}` : ' · no volunteers assigned yet'}
                    </p>
                  </div>
                  <Badge tone={full ? 'warning' : 'success'}>
                    {shift.assigned}{shift.capacity != null ? `/${shift.capacity}` : ''} filled
                  </Badge>
                </li>
              );
            })}
          </ul>
        ) : (
          <EmptyState
            icon={<CalendarClock size={22} />}
            title="No upcoming shifts"
            description="Shifts are scheduled per event — create one from an event's page."
          />
        )}
      </Card>
    </div>
  );
}
