import { redirect } from 'next/navigation';
import { CheckCircle2, Clock, Repeat, Users } from 'lucide-react';
import { getServerSession } from '@/lib/session';
import { serverApi } from '@/lib/server-api';
import { Card, CardHeader, DataTable, PageHeader, StatCard } from '@church-connect/ui';
import { FollowupQueue } from '@/components/followup-queue';
import { RecordVisitForm } from '@/components/record-visit-form';
import { ConvertVisitorButton } from '@/components/convert-visitor-button';

export const metadata = { title: 'Visitors' };

interface VisitorRow {
  memberId: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  email: string | null;
  status: string;
  lastVisit: string | null;
  visitCount: number;
  pendingFollowup: number;
}

export default async function VisitorsPage() {
  const session = await getServerSession();
  if (!session) redirect('/login?next=/admin/visitors');
  const api = await serverApi();

  const [visitors, followups, services] = await Promise.all([
    api.visitors.list({ pageSize: 50 }).catch(() => null),
    api.visitors.followups().catch(() => null),
    api.visitors.services().catch(() => ({ items: [] as { id: string; name: string }[] })),
  ]);

  const visitorRows: VisitorRow[] = visitors?.items ?? [];
  const followupRows = followups?.items ?? [];
  const totalVisitors = visitors?.total ?? visitorRows.length;
  const returningVisitors = visitorRows.filter((v) => v.visitCount > 1).length;
  const pendingFollowups = followupRows.filter((f) => f.status === 'pending').length;
  const completedFollowups = followupRows.filter((f) => f.status === 'completed').length;

  return (
    <div>
      <PageHeader
        title="Visitors & newcomers"
        description="Every guest matters — record visits and complete follow-ups."
        actions={<RecordVisitForm services={services.items.map((s) => ({ id: s.id, name: s.name }))} />}
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4 mb-6">
        <StatCard label="Total visitors" value={totalVisitors} icon={<Users size={20} />} tone="info" variant="solid" />
        <StatCard label="Returning guests" value={returningVisitors} icon={<Repeat size={20} />} tone="success" variant="solid" />
        <StatCard label="In follow-up" value={pendingFollowups} icon={<Clock size={20} />} tone="warning" variant="solid" />
        <StatCard label="Follow-ups done" value={completedFollowups} icon={<CheckCircle2 size={20} />} tone="purple" variant="solid" />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <FollowupQueue followups={followups?.items ?? []} />

        <Card>
          <CardHeader
            title={`Visitor register (${visitors?.total ?? 0})`}
            description="People whose latest status is visitor"
          />
          <DataTable<VisitorRow>
            rows={visitorRows}
            rowKey={(row) => row.memberId}
            columns={[
              {
                key: 'name',
                header: 'Visitor',
                render: (row) => (
                  <a href={`/admin/members/${row.memberId}`} className="font-medium text-brand hover:underline">
                    {row.firstName} {row.lastName}
                  </a>
                ),
              },
              { key: 'phone', header: 'Phone', render: (row) => <span className="text-[var(--cc-text-muted)]">{row.phone ?? '—'}</span> },
              { key: 'visits', header: 'Visits', render: (row) => <span className="tabular-nums">{row.visitCount}</span> },
              { key: 'last', header: 'Last visit', render: (row) => <span className="text-[var(--cc-text-muted)]">{row.lastVisit ?? '—'}</span> },
              {
                key: 'actions',
                header: '',
                render: (row) => (
                  <ConvertVisitorButton visitorId={row.memberId} name={`${row.firstName} ${row.lastName}`} />
                ),
              },
            ]}
          />
        </Card>
      </div>
    </div>
  );
}
