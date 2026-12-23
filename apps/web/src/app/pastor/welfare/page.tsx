import { redirect } from 'next/navigation';
import { getServerSession } from '@/lib/session';
import { serverApi } from '@/lib/server-api';
import { Badge, Card, CardHeader, PageHeader, StatCard } from '@church-connect/ui';
import { formatMoney, toMinorUnits } from '@church-connect/validation';
import { DisburseForm } from '@/components/disburse-form';

export const metadata = { title: 'Welfare' };

export default async function WelfarePage() {
  const session = await getServerSession();
  if (!session) redirect('/login?next=/pastor/welfare');
  const api = await serverApi();

  const cases = await api.welfare.list().catch(() => ({ items: [] }));
  const canApprove = (session.permissions ?? []).includes('welfare:approve');

  const open = cases.items.filter((c) => c.status === 'open');
  const totalDisbursed = cases.items.reduce((sum, c) => sum + toMinorUnits(c.disbursedTotal), 0);

  return (
    <div>
      <PageHeader
        title="Welfare & outreach"
        description="Compassion cases, assessments and disbursements — approval separated from assessment."
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Open cases" value={open.length} />
        <StatCard label="All cases" value={cases.items.length} />
        <StatCard label="Total disbursed" value={formatMoney(totalDisbursed)} hint="Across all cases" />
      </div>

      <Card className="mt-6">
        <CardHeader title="Cases" description="Needs level from the latest assessment" />
        <ul className="divide-y divide-[var(--cc-border)]">
          {cases.items.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 text-sm">
              <div>
                <p className="font-medium">
                  {c.memberFirstName} {c.memberLastName}
                </p>
                <p className="text-xs text-[var(--cc-text-muted)] mt-0.5">
                  {c.caseType} · opened {new Date(c.openedAt).toLocaleDateString('en-KE')}
                  {c.requestedAmount ? ` · requested ${formatMoney(toMinorUnits(c.requestedAmount))}` : ''}
                </p>
                {c.description ? (
                  <p className="text-xs text-[var(--cc-text-subtle)] mt-1 max-w-lg">{c.description}</p>
                ) : null}
              </div>
              <div className="flex items-center gap-3">
                {c.needsLevel ? (
                  <Badge tone={c.needsLevel === 'high' ? 'danger' : c.needsLevel === 'medium' ? 'warning' : 'neutral'}>
                    {c.needsLevel} need
                  </Badge>
                ) : null}
                {toMinorUnits(c.disbursedTotal) > 0 ? (
                  <span className="text-xs text-[var(--cc-text-muted)]">
                    {formatMoney(toMinorUnits(c.disbursedTotal))} disbursed
                  </span>
                ) : null}
                <Badge tone={c.status === 'open' ? 'warning' : c.status === 'assisted' ? 'success' : 'neutral'}>{c.status}</Badge>
                {c.status === 'open' && canApprove ? <DisburseForm caseId={c.id} canApprove={canApprove} /> : null}
              </div>
            </li>
          ))}
          {cases.items.length === 0 ? (
            <li className="px-5 py-8 text-center text-sm text-[var(--cc-text-muted)]">No welfare cases.</li>
          ) : null}
        </ul>
      </Card>
    </div>
  );
}
