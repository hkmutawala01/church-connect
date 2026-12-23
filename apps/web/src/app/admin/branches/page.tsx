import { redirect } from 'next/navigation';
import { getServerSession } from '@/lib/session';
import { serverApi } from '@/lib/server-api';
import { Badge, Card, CardHeader, EmptyState, PageHeader } from '@church-connect/ui';

export const metadata = { title: 'Branch performance' };

/** Branch analytics (R3): multi-site comparison from live data. */
export default async function BranchesPage() {
  const session = await getServerSession();
  if (!session) redirect('/login?next=/admin/branches');
  const api = await serverApi();
  const data = await api.insights.branches().catch(() => ({ items: [], currency: 'KES' }));
  const currency = data.currency ?? 'KES';
  const totalMembers = data.items.reduce((sum, b) => sum + b.members, 0) || 1;

  return (
    <div>
      <PageHeader
        title="Branch performance"
        description="Multi-site comparison: membership, growth, 8-week attendance and 30-day giving per branch."
      />
      {data.items.length === 0 ? (
        <Card>
          <CardHeader title="No branches yet" description="Branches appear here once your church adds them." />
          <EmptyState title="No branch data" />
        </Card>
      ) : (
        <Card>
          <CardHeader
            title={`Branches (${data.items.length})`}
            description={`Share of members, attendance over the last 8 weeks and giving over the last 30 days`}
          />
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wide text-[var(--cc-text-subtle)] border-b border-[var(--cc-border)]">
                  <th className="px-5 py-3 font-semibold">Branch</th>
                  <th className="px-5 py-3 font-semibold text-right">Members</th>
                  <th className="px-5 py-3 font-semibold text-right">New (30d)</th>
                  <th className="px-5 py-3 font-semibold text-right">Attendance (8w)</th>
                  <th className="px-5 py-3 font-semibold text-right">Giving (30d)</th>
                  <th className="px-5 py-3 font-semibold">Share</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--cc-border)]">
                {data.items.map((branch) => (
                  <tr key={branch.id} className="hover:bg-[var(--cc-surface-muted)]/50">
                    <td className="px-5 py-3.5">
                      <span className="font-medium">{branch.name}</span>
                      {branch.isMain ? <Badge tone="brand">Main</Badge> : null}
                    </td>
                    <td className="px-5 py-3.5 text-right tabular-nums">{branch.members}</td>
                    <td className="px-5 py-3.5 text-right tabular-nums">{branch.newMembers30d}</td>
                    <td className="px-5 py-3.5 text-right tabular-nums">{branch.attendance8w}</td>
                    <td className="px-5 py-3.5 text-right tabular-nums">
                      {currency} {branch.giving30d.toLocaleString()}
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-2 min-w-32">
                        <div className="h-2 rounded-full bg-brand/15 flex-1 overflow-hidden">
                          <div
                            className="h-full bg-brand rounded-full"
                            style={{ width: `${Math.round((branch.members / totalMembers) * 100)}%` }}
                          />
                        </div>
                        <span className="text-xs text-[var(--cc-text-muted)] tabular-nums w-9">
                          {Math.round((branch.members / totalMembers) * 100)}%
                        </span>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
