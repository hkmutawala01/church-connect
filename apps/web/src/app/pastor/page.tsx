import { redirect } from 'next/navigation';
import { CalendarDays, Church, HeartHandshake, UserPlus, Users } from 'lucide-react';
import { getServerSession } from '@/lib/session';
import { serverApi } from '@/lib/server-api';
import { Badge, Card, CardHeader, PageHeader, StatCard, statusTone } from '@church-connect/ui';

export const metadata = { title: 'Leadership overview' };

export default async function PastorOverview() {
  const session = await getServerSession();
  if (!session) redirect('/login?next=/pastor');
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
        The overview is unavailable right now. Please refresh in a moment.
      </Card>
    );
  }

  return (
    <div>
      <PageHeader
        title="Peace be with you"
        description={`A calm view of ${session.membership?.tenant.name} — the people, the services and the care.`}
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Congregation" value={summary.members.total} icon={<Users size={18} />} />
        <StatCard label="Members" value={summary.members.byStatus['member'] ?? 0} icon={<Church size={18} />} />
        <StatCard label="Visitors & regulars" value={(summary.members.byStatus['visitor'] ?? 0) + (summary.members.byStatus['regular_attender'] ?? 0)} icon={<UserPlus size={18} />} />
        <StatCard label="Weekly services" value={summary.services.total} icon={<CalendarDays size={18} />} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Newest in the family" description="Recently added people" />
          <ul className="divide-y divide-[var(--cc-border)]">
            {summary.members.recent.slice(0, 6).map((person) => (
              <li key={person.id} className="flex items-center justify-between px-5 py-3 text-sm">
                <div>
                  <p className="font-medium">{person.name}</p>
                  <p className="text-xs text-[var(--cc-text-muted)]">{person.branchName ?? '—'}</p>
                </div>
                <Badge tone={statusTone(person.status)}>{person.status.replace('_', ' ')}</Badge>
              </li>
            ))}
          </ul>
        </Card>

        <Card>
          <CardHeader
            title="Care & prayer"
            description="Pastoral modules arrive in the next release phases"
          />
          <div className="p-8 text-center text-sm text-[var(--cc-text-muted)] flex flex-col items-center gap-3">
            <HeartHandshake size={28} className="text-brand/40" />
            <p>
              Pastoral cases, prayer requests and welfare workflows are being activated in the
              coming phases. This portal will surface your care assignments here.
            </p>
          </div>
        </Card>
      </div>
    </div>
  );
}
