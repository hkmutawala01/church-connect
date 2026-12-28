import { notFound, redirect } from 'next/navigation';
import { Calendar, Mail, MapPin, Phone } from 'lucide-react';
import { Avatar, Badge, Card, CardHeader, PageHeader, statusTone } from '@church-connect/ui';
import { getServerSession } from '@/lib/session';
import { serverApi } from '@/lib/server-api';
import { MemberActions } from '@/components/member-actions';
import { MemberPhotoUpload } from '@/components/member-photo-upload';

interface MemberDetail {
  id: string;
  membershipNumber: string;
  firstName: string;
  lastName: string;
  gender: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  joinedAt: string | null;
  status: string;
  photoUrl: string | null;
  notes: string | null;
  branchName: string | null;
  families: { familyId: string; familyName: string; relationship: string }[];
  ministries: { id: string; name: string; role: string }[];
  timeline: { id: string; eventType: string; eventDate: string; notes: string | null }[];
}

export default async function MemberDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession();
  if (!session) redirect('/login?next=/admin/members');
  const { id } = await params;
  const api = await serverApi();

  let member: MemberDetail | null = null;
  try {
    member = (await api.members.detail(id)) as unknown as MemberDetail;
  } catch {
    member = null;
  }
  if (!member) notFound();

  return (
    <div>
      <PageHeader
        title={`${member.firstName} ${member.lastName}`}
        description={`${member.membershipNumber} · ${member.branchName ?? 'No branch'}`}
      />
      <div className="mb-6">
        <MemberActions
          member={{
            id: member.id,
            firstName: member.firstName,
            lastName: member.lastName,
            gender: member.gender,
            phone: member.phone,
            email: member.email,
            address: member.address,
            status: member.status,
            notes: member.notes,
          }}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="p-6">
          <div className="flex items-center gap-4">
            <Avatar name={`${member.firstName} ${member.lastName}`} size={64} src={member.photoUrl} />
            <div>
              <Badge tone={statusTone(member.status)}>{member.status.replace('_', ' ')}</Badge>
              <p className="text-xs text-[var(--cc-text-subtle)] mt-1.5">
                Joined {member.joinedAt ?? '—'}
              </p>
            </div>
          </div>
          <MemberPhotoUpload memberId={member.id} hasPhoto={Boolean(member.photoUrl)} />
          <ul className="mt-5 space-y-3 text-sm">
            <li className="flex items-center gap-2 text-[var(--cc-text-muted)]">
              <Phone size={14} /> {member.phone ?? 'No phone'}
            </li>
            <li className="flex items-center gap-2 text-[var(--cc-text-muted)]">
              <Mail size={14} /> {member.email ?? 'No email'}
            </li>
            <li className="flex items-center gap-2 text-[var(--cc-text-muted)]">
              <MapPin size={14} /> {member.address ?? 'No address'}
            </li>
            <li className="flex items-center gap-2 text-[var(--cc-text-muted)]">
              <Calendar size={14} /> {member.gender ? member.gender : '—'}
            </li>
          </ul>
          {member.notes ? (
            <p className="mt-4 pt-4 border-t border-[var(--cc-border)] text-sm text-[var(--cc-text-muted)]">
              {member.notes}
            </p>
          ) : null}
        </Card>

        <div className="lg:col-span-2 space-y-6">
          <Card>
            <CardHeader title="Ministries" description="Departments this person serves in" />
            {member.ministries.length > 0 ? (
              <ul className="divide-y divide-[var(--cc-border)]">
                {member.ministries.map((ministry) => (
                  <li key={ministry.id} className="flex items-center justify-between px-5 py-3 text-sm">
                    <span className="font-medium">{ministry.name}</span>
                    <Badge tone="brand">{ministry.role}</Badge>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-5 py-6 text-sm text-[var(--cc-text-muted)]">Not serving in any ministry yet.</p>
            )}
          </Card>

          <Card>
            <CardHeader title="Family" description="Household relationships" />
            {member.families.length > 0 ? (
              <ul className="divide-y divide-[var(--cc-border)]">
                {member.families.map((family) => (
                  <li key={family.familyId} className="flex items-center justify-between px-5 py-3 text-sm">
                    <span className="font-medium">{family.familyName}</span>
                    <Badge tone="neutral">{family.relationship}</Badge>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-5 py-6 text-sm text-[var(--cc-text-muted)]">Not linked to a family record.</p>
            )}
          </Card>

          <Card>
            <CardHeader title="Membership timeline" description="Recorded journey events" />
            {member.timeline.length > 0 ? (
              <ul className="divide-y divide-[var(--cc-border)]">
                {member.timeline.map((event) => (
                  <li key={event.id} className="flex items-center justify-between px-5 py-3 text-sm">
                    <span className="font-medium capitalize">{event.eventType.replace('_', ' ')}</span>
                    <span className="text-[var(--cc-text-muted)]">{event.eventDate}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-5 py-6 text-sm text-[var(--cc-text-muted)]">No timeline events recorded.</p>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
