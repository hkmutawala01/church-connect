import { redirect } from 'next/navigation';
import { Wallet } from 'lucide-react';
import { getServerSession } from '@/lib/session';
import { serverApi } from '@/lib/server-api';
import { Badge, Card, CardHeader, PageHeader, StatCard, statusTone } from '@church-connect/ui';
import { IssueInvoicesButton, MarkPaidButton } from '@/components/billing-actions';

export const metadata = { title: 'Billing' };

export default async function PlatformBillingPage() {
  const session = await getServerSession();
  if (!session) redirect('/login?next=/platform/billing');
  const api = await serverApi();

  const invoices = await api.platform.invoices().catch(() => null);

  if (!invoices) {
    return (
      <Card className="p-10 text-center text-[var(--cc-text-muted)]">
        Billing data is unavailable right now.
      </Card>
    );
  }

  return (
    <div>
      <PageHeader
        title="Billing"
        description="Subscription invoices for every church on the platform."
        actions={<IssueInvoicesButton />}
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard
          label="Collected (paid)"
          value={`${invoices.collected} KES`}
          icon={<Wallet size={18} />}
          hint={<span className="text-xs text-[var(--cc-text-subtle)]">all time</span>}
        />
        <StatCard
          label="Outstanding (issued)"
          value={`${invoices.outstanding} KES`}
          icon={<Wallet size={18} />}
          hint={<span className="text-xs text-[var(--cc-text-subtle)]">awaiting payment</span>}
        />
        <StatCard label="Invoices" value={invoices.total} icon={<Wallet size={18} />} />
      </div>

      <Card className="mt-6">
        <CardHeader
          title="Invoice register"
          description="One invoice per subscription per billing period — issuing is idempotent"
        />
        {invoices.items.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[var(--cc-border)] text-left text-xs text-[var(--cc-text-muted)] uppercase tracking-wide">
                  <th className="px-5 py-3 font-medium">Invoice</th>
                  <th className="px-5 py-3 font-medium">Church</th>
                  <th className="px-5 py-3 font-medium">Plan</th>
                  <th className="px-5 py-3 font-medium">Period</th>
                  <th className="px-5 py-3 font-medium text-right">Amount</th>
                  <th className="px-5 py-3 font-medium">Status</th>
                  <th className="px-5 py-3 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--cc-border)]">
                {invoices.items.map((invoice) => (
                  <tr key={invoice.id}>
                    <td className="px-5 py-3 font-medium tabular-nums">{invoice.invoiceNumber}</td>
                    <td className="px-5 py-3">{invoice.tenantName}</td>
                    <td className="px-5 py-3 text-[var(--cc-text-muted)]">{invoice.planName}</td>
                    <td className="px-5 py-3 text-[var(--cc-text-muted)] tabular-nums">
                      {invoice.periodStart} → {invoice.periodEnd}
                    </td>
                    <td className="px-5 py-3 text-right font-semibold tabular-nums">
                      {invoice.currency} {Number(invoice.amount).toLocaleString('en-KE')}
                    </td>
                    <td className="px-5 py-3">
                      <Badge tone={statusTone(invoice.status === 'paid' ? 'completed' : invoice.status)}>
                        {invoice.status}
                      </Badge>
                    </td>
                    <td className="px-5 py-3 text-right">
                      {invoice.status === 'issued' ? <MarkPaidButton invoiceId={invoice.id} /> : (
                        <span className="text-xs text-[var(--cc-text-subtle)]">
                          paid {invoice.paidAt?.slice(0, 10) ?? ''}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="px-5 py-10 text-center text-sm text-[var(--cc-text-muted)]">
            No invoices yet — issue this month&rsquo;s invoices to create them.
          </p>
        )}
      </Card>
    </div>
  );
}
