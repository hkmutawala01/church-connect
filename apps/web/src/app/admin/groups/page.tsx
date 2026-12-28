import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Users } from 'lucide-react';
import { getServerSession } from '@/lib/session';
import { serverApi } from '@/lib/server-api';
import { Badge, Card, CardHeader, EmptyState, PageHeader, StatCard } from '@church-connect/ui';

export const metadata = { title: 'Small groups' };

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export default async function GroupsPage() {
  const session = await getServerSession();
  if (!session) redirect('/login?next=/admin/groups');
  const api = await serverApi();

  const groups = await api.groups.list().catch(() => ({ items: [] }));

  return (
    <div>
      <PageHeader
        title="Small groups"
        description="Fellowships and care groups meeting through the week."
      />

      <div className="grid gap-4 sm:grid-cols-2 mb-6">
        <StatCard label="Small groups" value={groups.items.length} icon={<Users size={20} />} tone="info" />
        <StatCard
          label="Members in groups"
          value={groups.items.reduce((sum, g) => sum + g.memberCount, 0)}
          icon={<Users size={20} />}
          tone="success"
        />
      </div>

      <Card>
        <CardHeader
          title={`Groups (${groups.items.length})`}
          description="Click a group to view its members and meeting details"
        />
        {groups.items.length > 0 ? (
          <ul className="divide-y divide-[var(--cc-border)]">
            {groups.items.map((group) => (
              <li key={group.id}>
                <Link
                  href={`/admin/groups/${group.id}`}
                  className="flex items-center justify-between px-5 py-3.5 hover:bg-[var(--cc-surface-muted)]/50 transition"
                >
                  <div>
                    <p className="font-medium">{group.name}</p>
                    <p className="text-xs text-[var(--cc-text-muted)] mt-0.5">
                      {group.meetingDay !== null ? `${DAY_NAMES[group.meetingDay]}s · ${group.meetingTime ?? ''} · ` : ''}
                      {group.location ?? 'Location to be confirmed'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {group.leaderName ? (
                      <span className="text-xs text-[var(--cc-text-muted)]">Led by {group.leaderName}</span>
                    ) : null}
                    <Badge tone="brand">{group.memberCount} members</Badge>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState
            icon={<Users size={22} />}
            title="No small groups yet"
            description="Groups appear here as they are created under Ministries & groups."
          />
        )}
      </Card>
    </div>
  );
}
