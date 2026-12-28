import { redirect } from 'next/navigation';
import { CheckCircle2, HandCoins, Target } from 'lucide-react';
import { getServerSession } from '@/lib/session';
import { serverApi } from '@/lib/server-api';
import { Badge, Card, CardHeader, PageHeader, StatCard, statusTone } from '@church-connect/ui';
import { formatMoney, toMinorUnits } from '@church-connect/validation';
import { PledgeActions } from '@/components/pledge-actions';

export const metadata = { title: 'Pledges' };

export default async function PledgesPage() {
  const session = await getServerSession();
  if (!session) redirect('/login?next=/admin/giving/pledges');
  const api = await serverApi();

  const pledges = await api.giving.pledges().catch(() => ({ items: [] }));
  const totalTarget = pledges.items.reduce((sum, p) => sum + toMinorUnits(p.amount), 0);
  const totalFulfilled = pledges.items.reduce((sum, p) => sum + toMinorUnits(p.fulfilledAmount), 0);
  const openCount = pledges.items.filter((p) => p.status === 'open').length;

  return (
    <div>
      <PageHeader title="Pledges" description="Faith commitments tracked against funds." />
      <div className="grid gap-4 sm:grid-cols-3 mb-6">
        <StatCard label="Total pledged" value={formatMoney(totalTarget)} icon={<Target size={20} />} tone="info" />
        <StatCard label="Fulfilled so far" value={formatMoney(totalFulfilled)} icon={<CheckCircle2 size={20} />} tone="success" />
        <StatCard label="Open pledges" value={openCount} icon={<HandCoins size={20} />} tone="warning" />
      </div>
      <Card>
        <CardHeader title={`${pledges.items.length} pledges`} />
        <ul className="divide-y divide-[var(--cc-border)]">
          {pledges.items.map((pledge) => {
            const target = toMinorUnits(pledge.amount);
            const fulfilled = toMinorUnits(pledge.fulfilledAmount);
            const pct = target > 0 ? Math.min(100, Math.round((fulfilled / target) * 100)) : 0;
            return (
              <li key={pledge.id} className="px-5 py-4">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <p className="font-medium">
                      {pledge.memberFirstName} {pledge.memberLastName}
                    </p>
                    <p className="text-xs text-[var(--cc-text-muted)] mt-0.5">
                      {pledge.fundName} · due {pledge.dueDate ?? '—'}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="text-right">
                      <p className="font-semibold tabular-nums">
                        {formatMoney(fulfilled)} <span className="text-[var(--cc-text-subtle)] font-normal">/ {formatMoney(target)}</span>
                      </p>
                      <Badge tone={statusTone(pledge.status)}>{pledge.status}</Badge>
                    </div>
                    <PledgeActions pledgeId={pledge.id} status={pledge.status} canDelete={fulfilled === 0} />
                  </div>
                </div>
                <div className="mt-2.5 h-1.5 rounded-full bg-[var(--cc-surface-muted)] overflow-hidden">
                  <div className="h-full bg-brand rounded-full" style={{ width: `${pct}%` }} />
                </div>
              </li>
            );
          })}
          {pledges.items.length === 0 ? (
            <li className="px-5 py-8 text-center text-sm text-[var(--cc-text-muted)]">No pledges recorded.</li>
          ) : null}
        </ul>
      </Card>
    </div>
  );
}
