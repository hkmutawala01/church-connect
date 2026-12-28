import { notFound, redirect } from 'next/navigation';
import { getServerSession } from '@/lib/session';
import { serverApi } from '@/lib/server-api';
import { Card, CardHeader, PageHeader } from '@church-connect/ui';
import { AddMemberControl } from '@/components/add-member-control';
import { EntityActions } from '@/components/entity-actions';
import { RemoveMemberButton } from '@/components/remove-member-button';

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

interface GroupDetail {
  id: string;
  name: string;
  description: string | null;
  meetingDay: number | null;
  meetingTime: string | null;
  location: string | null;
  members: { memberId: string; firstName: string; lastName: string; phone: string | null; joinedAt: string | null }[];
}

export default async function GroupDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession();
  if (!session) redirect('/login?next=/admin/groups');
  const { id } = await params;
  const api = await serverApi();

  let group: GroupDetail | null = null;
  try {
    group = (await api.groups.detail(id)) as unknown as GroupDetail;
  } catch {
    group = null;
  }
  if (!group) notFound();

  return (
    <div>
      <PageHeader
        title={group.name}
        description={`${group.meetingDay !== null ? `${DAY_NAMES[group.meetingDay]}s` : 'Flexible'}${group.meetingTime ? ` · ${group.meetingTime}` : ''} · ${group.location ?? '—'}`}
        actions={<AddMemberControl target="group" targetId={group.id} />}
      />
      <div className="mb-6">
        <EntityActions
          kind="group"
          id={group.id}
          name={group.name}
          description={group.description}
          extra={{ location: group.location }}
          backHref="/admin/groups"
        />
      </div>
      <Card>
        <CardHeader title={`Members (${group.members.length})`} description={group.description ?? undefined} />
        <ul className="divide-y divide-[var(--cc-border)]">
          {group.members.map((person) => (
            <li key={person.memberId} className="flex items-center justify-between px-5 py-3 text-sm">
              <a href={`/admin/members/${person.memberId}`} className="font-medium text-brand hover:underline">
                {person.firstName} {person.lastName}
              </a>
              <div className="flex items-center gap-2">
                <span className="text-xs text-[var(--cc-text-muted)]">
                  {person.phone ?? '—'} · joined {person.joinedAt ?? '—'}
                </span>
                <RemoveMemberButton
                  target="group"
                  targetId={group.id}
                  memberId={person.memberId}
                  name={`${person.firstName} ${person.lastName}`}
                />
              </div>
            </li>
          ))}
          {group.members.length === 0 ? (
            <li className="px-5 py-8 text-center text-sm text-[var(--cc-text-muted)]">No members yet.</li>
          ) : null}
        </ul>
      </Card>
    </div>
  );
}
