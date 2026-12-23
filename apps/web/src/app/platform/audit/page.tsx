import { redirect } from 'next/navigation';
import { getServerSession } from '@/lib/session';
import { serverApi } from '@/lib/server-api';
import { Badge, Card, CardHeader, DataTable, PageHeader } from '@church-connect/ui';

export const metadata = { title: 'Audit log' };

interface AuditRow {
  id: string;
  tenantId: string | null;
  action: string;
  actorEmail: string | null;
  resourceType: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export default async function PlatformAuditPage() {
  const session = await getServerSession();
  if (!session) redirect('/login?next=/platform/audit');
  const api = await serverApi();
  const audit = await api.platform.audit().catch(() => ({ items: [] as AuditRow[], total: 0, page: 1, pageSize: 50 }));

  return (
    <div>
      <PageHeader
        title="Platform audit log"
        description="Append-only record of every privileged action — who did what, when."
      />
      <Card>
        <CardHeader title={`${audit.total} entries`} description="Newest first" />
        <DataTable<AuditRow>
          rows={audit.items}
          rowKey={(row) => row.id}
          columns={[
            {
              key: 'action',
              header: 'Action',
              render: (row) => <span className="font-mono text-sm">{row.action}</span>,
            },
            { key: 'actor', header: 'Actor', render: (row) => row.actorEmail ?? 'system' },
            {
              key: 'tenant',
              header: 'Church',
              render: (row) => (row.tenantId ? <span className="font-mono text-xs">{row.tenantId.slice(0, 8)}…</span> : '—'),
            },
            {
              key: 'meta',
              header: 'Details',
              render: (row) => (
                <span className="text-xs text-[var(--cc-text-muted)]">{JSON.stringify(row.metadata).slice(0, 80)}</span>
              ),
            },
            {
              key: 'when',
              header: 'When',
              render: (row) => (
                <span className="text-[var(--cc-text-muted)]">{new Date(row.createdAt).toLocaleString('en-KE')}</span>
              ),
            },
          ]}
        />
      </Card>
    </div>
  );
}
