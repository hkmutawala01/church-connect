import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getServerSession } from '@/lib/session';
import { serverApi } from '@/lib/server-api';
import { Badge, Card, CardHeader, PageHeader } from '@church-connect/ui';

export const metadata = { title: 'Ministries' };

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export default async function MinistriesPage() {
  const session = await getServerSession();
  if (!session) redirect('/login?next=/admin/ministries');
  const api = await serverApi();

  const [ministries, groups] = await Promise.all([
    api.ministries.list().catch(() => ({ items: [] })),
    api.groups.list().catch(() => ({ items: [] })),
  ]);

  return (
    <div>
      <PageHeader title="Ministries & groups" description="Departments, fellowships and their teams." />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title={`Ministries (${ministries.items.length})`} description="Departments and their serving teams" />
          <ul className="divide-y divide-[var(--cc-border)]">
            {ministries.items.map((ministry) => (
              <li key={ministry.id}>
                <Link href={`/admin/ministries/${ministry.id}`} className="flex items-center justify-between px-5 py-3.5 hover:bg-[var(--cc-surface-muted)]/50 transition">
                  <div>
                    <p className="font-medium">{ministry.name}</p>
                    <p className="text-xs text-[var(--cc-text-muted)] mt-0.5">
                      Led by {ministry.leaderName ?? '—'}
                    </p>
                  </div>
                  <Badge tone="brand">{ministry.memberCount} serving</Badge>
                </Link>
              </li>
            ))}
          </ul>
        </Card>

        <Card>
          <CardHeader title={`Small groups (${groups.items.length})`} description="Fellowships meeting through the week" />
          <ul className="divide-y divide-[var(--cc-border)]">
            {groups.items.map((group) => (
              <li key={group.id}>
                <Link href={`/admin/groups/${group.id}`} className="flex items-center justify-between px-5 py-3.5 hover:bg-[var(--cc-surface-muted)]/50 transition">
                  <div>
                    <p className="font-medium">{group.name}</p>
                    <p className="text-xs text-[var(--cc-text-muted)] mt-0.5">
                      {group.meetingDay !== null ? `${DAY_NAMES[group.meetingDay]}s · ${group.meetingTime ?? ''} · ` : ''}
                      {group.location ?? '—'}
                    </p>
                  </div>
                  <Badge tone="brand">{group.memberCount} members</Badge>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}
