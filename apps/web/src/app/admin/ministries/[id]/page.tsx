import { notFound, redirect } from 'next/navigation';
import { getServerSession } from '@/lib/session';
import { serverApi } from '@/lib/server-api';
import { Badge, Card, CardHeader, PageHeader } from '@church-connect/ui';
import { AddMemberControl } from '@/components/add-member-control';
import { EntityActions } from '@/components/entity-actions';
import { RemoveMemberButton } from '@/components/remove-member-button';

interface MinistryDetail {
  id: string;
  name: string;
  description: string | null;
  category: string | null;
  isActive: boolean;
  team: { memberId: string; firstName: string; lastName: string; role: string; status: string; phone: string | null }[];
}

export default async function MinistryDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession();
  if (!session) redirect('/login?next=/admin/ministries');
  const { id } = await params;
  const api = await serverApi();

  let ministry: MinistryDetail | null = null;
  try {
    ministry = (await api.ministries.detail(id)) as unknown as MinistryDetail;
  } catch {
    ministry = null;
  }
  if (!ministry) notFound();

  return (
    <div>
      <PageHeader
        title={ministry.name}
        description={ministry.description ?? `Category: ${ministry.category ?? 'general'}`}
        actions={<AddMemberControl target="ministry" targetId={ministry.id} />}
      />
      <div className="mb-6">
        <EntityActions
          kind="ministry"
          id={ministry.id}
          name={ministry.name}
          description={ministry.description}
          backHref="/admin/ministries"
        />
      </div>
      <Card>
        <CardHeader title={`Serving team (${ministry.team.length})`} />
        <ul className="divide-y divide-[var(--cc-border)]">
          {ministry.team.map((person) => (
            <li key={person.memberId} className="flex items-center justify-between px-5 py-3 text-sm">
              <div>
                <a href={`/admin/members/${person.memberId}`} className="font-medium text-brand hover:underline">
                  {person.firstName} {person.lastName}
                </a>
                <p className="text-xs text-[var(--cc-text-muted)]">{person.phone ?? '—'}</p>
              </div>
              <div className="flex items-center gap-2">
                <Badge tone={person.role === 'leader' ? 'brand' : 'neutral'}>{person.role}</Badge>
                <RemoveMemberButton
                  target="ministry"
                  targetId={ministry.id}
                  memberId={person.memberId}
                  name={`${person.firstName} ${person.lastName}`}
                />
              </div>
            </li>
          ))}
          {ministry.team.length === 0 ? (
            <li className="px-5 py-8 text-center text-sm text-[var(--cc-text-muted)]">
              Nobody serving here yet — add the first person.
            </li>
          ) : null}
        </ul>
      </Card>
    </div>
  );
}
