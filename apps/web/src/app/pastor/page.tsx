import { redirect } from 'next/navigation';
import { CalendarDays, Church, HeartHandshake, MessageSquare, UserPlus, Users } from 'lucide-react';
import { getServerSession } from '@/lib/session';
import { serverApi } from '@/lib/server-api';
import { Badge, Card, CardHeader, PageHeader, StatCard, statusTone } from '@church-connect/ui';

export const metadata = { title: 'Leadership overview' };

export default async function PastorOverview() {
  const session = await getServerSession();
  if (!session) redirect('/login?next=/pastor');
  const api = await serverApi();

  const [dashboard, cases, prayers, welfare] = await Promise.all([
    api.dashboard.summary().catch(() => null),
    api.pastoral.cases().catch(() => ({ items: [] })),
    api.prayer.list({ status: 'open' }).catch(() => ({ items: [] })),
    api.welfare.list('open').catch(() => ({ items: [] })),
  ]);

  const openCases = cases.items.filter((c) => c.status !== 'closed');

  return (
    <div>
      <PageHeader
        title="Peace be with you"
        description={`A calm view of ${session.membership?.tenant.name} — the people, the care and the prayers.`}
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Congregation" value={dashboard?.members.total ?? '—'} icon={<Users size={18} />} />
        <StatCard label="Open pastoral cases" value={openCases.length} icon={<HeartHandshake size={18} />} hint="Confidential — pastoral team only" />
        <StatCard label="Open prayer requests" value={prayers.items.length} icon={<MessageSquare size={18} />} />
        <StatCard label="Welfare cases open" value={welfare.items.length} icon={<Church size={18} />} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Your care docket" description="Pastoral cases by status" />
          <ul className="divide-y divide-[var(--cc-border)]">
            {cases.items.slice(0, 7).map((c) => (
              <li key={c.id} className="flex items-center justify-between px-5 py-3 text-sm">
                <div>
                  <a href={`/pastor/care/${c.id}`} className="font-medium text-brand hover:underline">
                    {c.title}
                  </a>
                  <p className="text-xs text-[var(--cc-text-muted)]">
                    {c.memberFirstName} {c.memberLastName} · {c.noteCount} note{c.noteCount === 1 ? '' : 's'}
                  </p>
                </div>
                <Badge tone={statusTone(c.status === 'in_progress' ? 'pending' : c.status === 'closed' ? 'inactive' : 'active')}>
                  {c.status.replace('_', ' ')}
                </Badge>
              </li>
            ))}
            {cases.items.length === 0 ? (
              <li className="px-5 py-8 text-center text-sm text-[var(--cc-text-muted)]">No cases — the flock is at peace.</li>
            ) : null}
          </ul>
        </Card>

        <Card>
          <CardHeader title="Prayer needs" description="Open requests (anonymous honoured)" />
          <ul className="divide-y divide-[var(--cc-border)]">
            {prayers.items.slice(0, 7).map((p) => (
              <li key={p.id} className="px-5 py-3 text-sm">
                <p className="font-medium">{p.title}</p>
                <p className="text-xs text-[var(--cc-text-muted)] mt-0.5">
                  {p.isAnonymous ? 'Anonymous' : `${p.submitterFirstName ?? ''} ${p.submitterLastName ?? ''}`} ·{' '}
                  {p.prayedForCount} prayed
                </p>
              </li>
            ))}
            {prayers.items.length === 0 ? (
              <li className="px-5 py-8 text-center text-sm text-[var(--cc-text-muted)]">No open requests.</li>
            ) : null}
          </ul>
        </Card>
      </div>

      <Card className="mt-6">
        <CardHeader title="Newest in the family" description="Recently added people" />
        <ul className="divide-y divide-[var(--cc-border)]">
          {(dashboard?.members.recent ?? []).slice(0, 5).map((person) => (
            <li key={person.id} className="flex items-center justify-between px-5 py-3 text-sm">
              <div>
                <p className="font-medium">{person.name}</p>
                <p className="text-xs text-[var(--cc-text-muted)] flex items-center gap-1.5">
                  <CalendarDays size={11} /> {person.branchName ?? '—'}
                </p>
              </div>
              <Badge tone={statusTone(person.status)}>{person.status.replace('_', ' ')}</Badge>
            </li>
          ))}
        </ul>
      </Card>

      <p className="mt-6 text-xs text-[var(--cc-text-subtle)] flex items-center gap-1.5">
        <UserPlus size={13} /> Counselling notes are encrypted at rest (AES-256-GCM) and visible only to the pastoral team.
      </p>
    </div>
  );
}
