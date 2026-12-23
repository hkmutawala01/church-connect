import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getServerSession } from '@/lib/session';
import { serverApi } from '@/lib/server-api';
import { Badge, Card, CardHeader, PageHeader, statusTone } from '@church-connect/ui';

export const metadata = { title: 'Pastoral care' };

export default async function CareListPage() {
  const session = await getServerSession();
  if (!session) redirect('/login?next=/pastor/care');
  const api = await serverApi();

  const [cases, visits] = await Promise.all([
    api.pastoral.cases().catch(() => ({ items: [] })),
    api.pastoral.visits().catch(() => ({ items: [] })),
  ]);

  return (
    <div>
      <PageHeader
        title="Pastoral care"
        description="Confidential cases and visitation. Notes are encrypted at rest and visible only to the pastoral team."
      />

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title={`Cases (${cases.items.length})`} description="Counselling, illness, bereavement and restoration" />
          <ul className="divide-y divide-[var(--cc-border)]">
            {cases.items.map((c) => (
              <li key={c.id}>
                <Link href={`/pastor/care/${c.id}`} className="flex items-center justify-between px-5 py-3.5 hover:bg-[var(--cc-surface-muted)]/50 transition">
                  <div>
                    <p className="font-medium">{c.title}</p>
                    <p className="text-xs text-[var(--cc-text-muted)] mt-0.5">
                      {c.memberFirstName} {c.memberLastName} · {c.category} · {c.noteCount} encrypted note{c.noteCount === 1 ? '' : 's'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {c.pastorFirstName ? (
                      <span className="text-xs text-[var(--cc-text-subtle)] hidden sm:block">
                        {c.pastorFirstName} {c.pastorLastName}
                      </span>
                    ) : null}
                    <Badge tone={statusTone(c.status === 'in_progress' ? 'pending' : c.status === 'closed' ? 'inactive' : 'active')}>
                      {c.status.replace('_', ' ')}
                    </Badge>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </Card>

        <Card>
          <CardHeader title="Visitation" description="Recent and upcoming visits" />
          <ul className="divide-y divide-[var(--cc-border)]">
            {visits.items.slice(0, 10).map((visit) => (
              <li key={visit.id} className="px-5 py-3 text-sm">
                <p className="font-medium">
                  {visit.memberFirstName} {visit.memberLastName}
                </p>
                <p className="text-xs text-[var(--cc-text-muted)] mt-0.5">
                  {visit.visitType.replace('_', ' ')} ·{' '}
                  {new Date(visit.scheduledAt).toLocaleDateString('en-KE', { day: 'numeric', month: 'short' })}
                  {visit.completedAt ? ' · completed' : ' · scheduled'}
                </p>
              </li>
            ))}
            {visits.items.length === 0 ? (
              <li className="px-5 py-8 text-center text-sm text-[var(--cc-text-muted)]">No visits scheduled.</li>
            ) : null}
          </ul>
        </Card>
      </div>
    </div>
  );
}
