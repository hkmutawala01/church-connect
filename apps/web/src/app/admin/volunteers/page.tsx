import { redirect } from 'next/navigation';
import { getServerSession } from '@/lib/session';
import { serverApi } from '@/lib/server-api';
import { Badge, Card, CardHeader, DataTable, PageHeader, statusTone } from '@church-connect/ui';

export const metadata = { title: 'Volunteers' };

export default async function VolunteersPage() {
  const session = await getServerSession();
  if (!session) redirect('/login?next=/admin/volunteers');
  const api = await serverApi();

  const volunteers = await api.volunteers.list().catch(() => ({ items: [] }));

  return (
    <div>
      <PageHeader
        title="Volunteers"
        description="The serving heart of the church — enlist people from their member records."
      />
      <Card>
        <CardHeader title={`Volunteer directory (${volunteers.items.length})`} />
        <DataTable
          rows={volunteers.items}
          rowKey={(row) => row.id}
          columns={[
            {
              key: 'name',
              header: 'Volunteer',
              render: (row) => (
                <a href={`/admin/members/${row.memberId}`} className="font-medium text-brand hover:underline">
                  {row.firstName} {row.lastName}
                </a>
              ),
            },
            { key: 'phone', header: 'Phone', render: (row) => <span className="text-[var(--cc-text-muted)]">{row.phone ?? '—'}</span> },
            {
              key: 'skills',
              header: 'Skills',
              render: (row) => (
                <div className="flex flex-wrap gap-1">
                  {(row.skills ?? []).map((skill) => (
                    <Badge key={skill} tone="neutral">{skill.replace('_', ' ')}</Badge>
                  ))}
                </div>
              ),
            },
            { key: 'status', header: 'Status', render: (row) => <Badge tone={statusTone(row.status)}>{row.status}</Badge> },
          ]}
        />
      </Card>
    </div>
  );
}
