import { redirect } from 'next/navigation';
import { Baby, DoorOpen, ShieldCheck, UserCheck } from 'lucide-react';
import { getServerSession } from '@/lib/session';
import { serverApi } from '@/lib/server-api';
import { Badge, Card, CardHeader, DataTable, PageHeader, StatCard } from '@church-connect/ui';
import { CheckinBoard } from '@/components/checkin-board';

export const metadata = { title: 'Children' };

interface ChildRow {
  id: string;
  firstName: string;
  lastName: string;
  dateOfBirth: string | null;
  notes: string | null;
  classroomName: string | null;
  guardianName: string | null;
  mediaConsent: string | null;
}

interface CheckinRow {
  id: string;
  checkedInAt: string;
  checkedOutAt: string | null;
  releasedTo: string | null;
  releaseVerification: string | null;
  codeIssued: boolean;
  childFirstName: string;
  childLastName: string;
  classroomName: string | null;
}

export default async function ChildrenPage() {
  const session = await getServerSession();
  if (!session) redirect('/login?next=/admin/children');
  const api = await serverApi();
  const permissions = session.permissions ?? [];
  const canSeeSafeguarding = permissions.includes('safeguarding:read');
  const canWriteChildren = permissions.includes('children:write');

  const [childrenList, classrooms, incidents, checkins] = await Promise.all([
    api.childrenRegistry.list().catch(() => ({ items: [] })),
    api.childrenRegistry.classrooms().catch(() => ({ items: [] })),
    canSeeSafeguarding
      ? api.childrenRegistry.incidents().catch(() => ({ items: [] }))
      : Promise.resolve({ items: [] }),
    api.childrenRegistry.checkins().catch(() => ({ items: [] })),
  ]);

  const rows: ChildRow[] = childrenList.items;

  return (
    <div>
      <PageHeader
        title="Children's ministry"
        description="Secure registry: guardians, classrooms, media consent and check-in."
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4 mb-6">
        <StatCard label="Registered children" value={rows.length} icon={<Baby size={20} />} tone="info" variant="solid" />
        <StatCard
          label="Checked in today"
          value={(checkins.items as CheckinRow[]).filter((c) => !c.checkedOutAt).length}
          icon={<UserCheck size={20} />}
          tone="success"
          variant="solid"
        />
        <StatCard label="Classrooms" value={classrooms.items.length} icon={<DoorOpen size={20} />} tone="purple" variant="solid" />
        <StatCard
          label="Media consented"
          value={rows.filter((c) => c.mediaConsent === 'granted').length}
          icon={<ShieldCheck size={20} />}
          tone="warning"
          variant="solid"
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        {classrooms.items.map((classroom) => (
          <Card key={classroom.id} className="p-5">
            <p className="font-heading font-semibold text-brand">{classroom.name}</p>
            <p className="text-sm text-[var(--cc-text-muted)] mt-1">
              {classroom.enrolled} enrolled{classroom.capacity ? ` of ${classroom.capacity}` : ''}
              {classroom.ageRange ? ` · ages ${classroom.ageRange}` : ''}
            </p>
          </Card>
        ))}
      </div>

      <CheckinBoard
        childrenList={rows.map((child) => ({ id: child.id, name: `${child.firstName} ${child.lastName}` }))}
        classrooms={classrooms.items.map((classroom) => ({ id: classroom.id, name: classroom.name }))}
        initialCheckins={checkins.items as CheckinRow[]}
        canWrite={canWriteChildren}
      />

      <Card className="mt-6">
        <CardHeader title={`Children (${rows.length})`} description="Guardian and classroom assignments" />
        <DataTable<ChildRow>
          rows={rows}
          rowKey={(row) => row.id}
          columns={[
            {
              key: 'name',
              header: 'Child',
              render: (row) => (
                <a href={`/admin/children/${row.id}`} className="font-medium text-brand hover:underline">
                  {row.firstName} {row.lastName}
                </a>
              ),
            },
            { key: 'classroom', header: 'Classroom', render: (row) => row.classroomName ?? 'Unassigned' },
            { key: 'guardian', header: 'Guardian', render: (row) => row.guardianName ?? '—' },
            { key: 'dob', header: 'Born', render: (row) => <span className="text-[var(--cc-text-muted)]">{row.dateOfBirth ?? '—'}</span> },
            {
              key: 'consent',
              header: 'Media consent',
              render: (row) => (
                <Badge tone={row.mediaConsent === 'granted' ? 'success' : row.mediaConsent === 'denied' ? 'danger' : 'warning'}>
                  {row.mediaConsent ?? 'pending'}
                </Badge>
              ),
            },
            {
              key: 'notes',
              header: 'Medical notes',
              render: (row) => (row.notes ? <span className="text-xs text-[var(--cc-warning)]">{row.notes}</span> : '—'),
            },
          ]}
        />
      </Card>

      {canSeeSafeguarding ? (
        <Card className="mt-6">
          <CardHeader
            title={`Safeguarding incidents (${incidents.items.length})`}
            description="Separate permission · descriptions encrypted at rest"
            action={<ShieldCheck size={15} className="text-brand" />}
          />
          <ul className="divide-y divide-[var(--cc-border)]">
            {incidents.items.map((incident) => (
              <li key={incident.id} className="px-5 py-4">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-medium">
                    {incident.child ?? 'General'} · {new Date(incident.createdAt).toLocaleDateString('en-KE')}
                  </p>
                  <div className="flex items-center gap-2">
                    <Badge tone={incident.severity === 'high' || incident.severity === 'critical' ? 'danger' : 'warning'}>
                      {incident.severity}
                    </Badge>
                    <Badge tone="neutral">{incident.status}</Badge>
                  </div>
                </div>
                <p className="text-sm text-[var(--cc-text-muted)] mt-1.5">{incident.description}</p>
                <p className="text-xs text-[var(--cc-text-subtle)] mt-1">Reported by {incident.reporter ?? 'Unknown'}</p>
              </li>
            ))}
            {incidents.items.length === 0 ? (
              <li className="px-5 py-8 text-center text-sm text-[var(--cc-text-muted)]">No incidents recorded.</li>
            ) : null}
          </ul>
        </Card>
      ) : (
        <Card className="mt-6 p-5 flex items-center gap-3 text-sm text-[var(--cc-text-muted)]">
          <ShieldCheck size={16} className="text-brand" />
          Safeguarding incident records require the separate safeguarding permission — not included in general
          administration or children-worker roles by design.
        </Card>
      )}
    </div>
  );
}
