import { notFound, redirect } from 'next/navigation';
import { getServerSession } from '@/lib/session';
import { serverApi } from '@/lib/server-api';
import { Badge, Card, CardHeader, DataTable, PageHeader } from '@church-connect/ui';
import { ExportButton, OffboardButton, PlanSelect, StatusButton } from '@/components/platform-actions';

export const metadata = { title: 'Church detail' };

interface AuditRow {
  action: string;
  createdAt: string;
  actorEmail: string | null;
}

export default async function TenantDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await getServerSession();
  if (!session) redirect(`/login?next=/platform/tenants/${id}`);
  const api = await serverApi();

  let detail;
  try {
    detail = await api.platform.tenantDetail(id);
  } catch {
    notFound();
  }
  const plans = await api.platform.plans().catch(() => ({ items: [] }));
  const canWrite = (session.permissions ?? []).includes('platform:tenants:write');

  return (
    <div>
      <PageHeader
        title={detail.tenant.name}
        description={`${detail.tenant.slug} · ${detail.tenant.country ?? '—'} · ${detail.tenant.timezone}`}
        actions={canWrite ? <StatusButton tenantId={detail.tenant.id} status={detail.tenant.status} /> : null}
      />

      <div className="grid gap-6 lg:grid-cols-3">
        <Card>
          <CardHeader title="Status" />
          <div className="p-5 space-y-3 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-[var(--cc-text-muted)]">Lifecycle</span>
              <Badge tone={detail.tenant.status === 'active' ? 'success' : detail.tenant.status === 'suspended' ? 'warning' : 'neutral'}>
                {detail.tenant.status}
              </Badge>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[var(--cc-text-muted)]">Members</span>
              <span className="font-semibold">{detail.usage.member_count}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[var(--cc-text-muted)]">Branches</span>
              <span className="font-semibold">{detail.usage.branch_count}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[var(--cc-text-muted)]">Currency</span>
              <span className="font-semibold">{detail.tenant.currency}</span>
            </div>
          </div>
        </Card>

        <Card>
          <CardHeader title="Subscription" />
          <div className="p-5 space-y-3 text-sm">
            {detail.subscription ? (
              <>
                <div className="flex items-center justify-between">
                  <span className="text-[var(--cc-text-muted)]">Plan</span>
                  <span className="font-semibold">{detail.subscription.plan}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[var(--cc-text-muted)]">Status</span>
                  <Badge tone="success">{detail.subscription.status}</Badge>
                </div>
                {detail.subscription.currentPeriodEnd ? (
                  <div className="flex items-center justify-between">
                    <span className="text-[var(--cc-text-muted)]">Renews</span>
                    <span>{new Date(detail.subscription.currentPeriodEnd).toLocaleDateString('en-KE')}</span>
                  </div>
                ) : null}
              </>
            ) : (
              <p className="text-[var(--cc-text-muted)]">No subscription on record.</p>
            )}
            {canWrite && (session.permissions ?? []).includes('platform:subscriptions:write') ? (
              <PlanSelect tenantId={detail.tenant.id} currentCode={detail.subscription?.planCode ?? null} plans={plans.items} />
            ) : null}
          </div>
        </Card>

        <Card>
          <CardHeader title="Domains" description="Custom domains serve this church's public site" />
          <div className="p-5 space-y-2 text-sm">
            {detail.domains.length === 0 ? (
              <p className="text-[var(--cc-text-muted)]">No custom domains configured.</p>
            ) : (
              detail.domains.map((d) => (
                <div key={d.domain} className="flex items-center justify-between">
                  <span className="font-mono text-xs">{d.domain}</span>
                  <Badge tone={d.verifiedAt ? 'success' : 'warning'}>{d.verifiedAt ? 'verified' : 'pending'}</Badge>
                </div>
              ))
            )}
          </div>
        </Card>
      </div>

      <Card className="mt-6">
        <CardHeader
          title="Data & offboarding"
          description="Export is audit-logged; offboarding is irreversible and requires typed confirmation"
        />
        <div className="p-5 flex flex-wrap items-center gap-3">
          {canWrite ? (
            <>
              <ExportButton tenantId={detail.tenant.id} />
              <OffboardButton tenantId={detail.tenant.id} slug={detail.tenant.slug} />
            </>
          ) : (
            <p className="text-sm text-[var(--cc-text-muted)]">Requires platform write permissions.</p>
          )}
        </div>
      </Card>

      <Card className="mt-6">
        <CardHeader title="Recent activity" description="Latest audit entries for this church" />
        <DataTable<AuditRow>
          rows={detail.recentAudit}
          rowKey={(row) => `${row.action}-${row.createdAt}`}
          columns={[
            { key: 'action', header: 'Action', render: (row) => <span className="font-mono text-sm">{row.action}</span> },
            { key: 'actor', header: 'Actor', render: (row) => row.actorEmail ?? 'system' },
            {
              key: 'when',
              header: 'When',
              render: (row) => <span className="text-[var(--cc-text-muted)]">{new Date(row.createdAt).toLocaleString('en-KE')}</span>,
            },
          ]}
        />
      </Card>
    </div>
  );
}
