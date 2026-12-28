import { notFound, redirect } from 'next/navigation';
import { getServerSession } from '@/lib/session';
import { serverApi } from '@/lib/server-api';
import { Badge, Card, CardHeader, PageHeader } from '@church-connect/ui';
import { AddMemberControl } from '@/components/add-member-control';
import { EntityActions } from '@/components/entity-actions';
import { RemoveMemberButton } from '@/components/remove-member-button';

interface FamilyDetail {
  id: string;
  familyName: string;
  notes: string | null;
  members: { id: string; firstName: string; lastName: string; status: string; phone: string | null; relationship: string; isPrimary: boolean }[];
}

export default async function FamilyDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession();
  if (!session) redirect('/login?next=/admin/families');
  const { id } = await params;
  const api = await serverApi();

  let family: FamilyDetail | null = null;
  try {
    family = (await api.families.detail(id)) as unknown as FamilyDetail;
  } catch {
    family = null;
  }
  if (!family) notFound();

  return (
    <div>
      <PageHeader
        title={family.familyName}
        description={family.notes ?? undefined}
        actions={<AddMemberControl target="family" targetId={family.id} label="Link person" />}
      />
      <div className="mb-6">
        <EntityActions
          kind="family"
          id={family.id}
          name={family.familyName}
          description={family.notes}
          backHref="/admin/families"
        />
      </div>
      <Card>
        <CardHeader title={`Household (${family.members.length})`} />
        <ul className="divide-y divide-[var(--cc-border)]">
          {family.members.map((person) => (
            <li key={person.id} className="flex items-center justify-between px-5 py-3 text-sm">
              <div>
                <a href={`/admin/members/${person.id}`} className="font-medium text-brand hover:underline">
                  {person.firstName} {person.lastName}
                </a>
                <p className="text-xs text-[var(--cc-text-muted)]">{person.phone ?? '—'}</p>
              </div>
              <div className="flex items-center gap-2">
                <Badge tone={person.isPrimary ? 'brand' : 'neutral'}>{person.relationship}</Badge>
                <RemoveMemberButton
                  target="family"
                  targetId={family.id}
                  memberId={person.id}
                  name={`${person.firstName} ${person.lastName}`}
                />
              </div>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
