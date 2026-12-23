import { redirect } from 'next/navigation';
import { HandCoins, Receipt, TrendingUp, Wallet } from 'lucide-react';
import { getServerSession } from '@/lib/session';
import { serverApi } from '@/lib/server-api';
import { Card, CardHeader, DataTable, PageHeader, StatCard } from '@church-connect/ui';
import { RecordDonationForm } from '@/components/record-donation-form';
import { formatMoney, toMinorUnits } from '@church-connect/validation';

export const metadata = { title: 'Giving' };

interface RecentDonation {
  id: string;
  amount: string;
  channel: string;
  donationDate: string;
  donorFirstName: string | null;
  donorLastName: string | null;
  fundName: string;
}

export default async function GivingPage() {
  const session = await getServerSession();
  if (!session) redirect('/login?next=/admin/giving');
  const api = await serverApi();

  const [summary, funds] = await Promise.all([
    api.giving.summary().catch(() => null),
    api.giving.funds().catch(() => ({ items: [] })),
  ]);

  return (
    <div>
      <PageHeader
        title="Giving"
        description="Tithes, offerings and designated gifts — recorded with receipts and a balanced ledger."
        actions={<RecordDonationForm funds={funds.items.map((f) => ({ id: f.id, name: f.name }))} />}
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="This month" value={formatMoney(toMinorUnits(summary?.monthTotal ?? '0'))} icon={<TrendingUp size={18} />} />
        <StatCard label="This year" value={formatMoney(toMinorUnits(summary?.yearTotal ?? '0'))} icon={<Wallet size={18} />} />
        <StatCard label="Donations recorded" value={summary?.donationCount ?? 0} icon={<Receipt size={18} />} />
        <StatCard label="Open pledges" value={summary?.openPledges ?? 0} icon={<HandCoins size={18} />} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="By fund" description="Month and year totals per fund" />
          <DataTable
            rows={summary?.byFund ?? []}
            rowKey={(row) => row.fundId}
            columns={[
              { key: 'fund', header: 'Fund', render: (row) => <span className="font-medium">{row.fundName}</span> },
              { key: 'month', header: 'This month', render: (row) => <span className="tabular-nums">{formatMoney(toMinorUnits(row.monthTotal))}</span> },
              { key: 'year', header: 'This year', render: (row) => <span className="tabular-nums text-[var(--cc-text-muted)]">{formatMoney(toMinorUnits(row.yearTotal))}</span> },
            ]}
          />
        </Card>

        <Card>
          <CardHeader title="Recent donations" description="Latest recorded giving" />
          <ul className="divide-y divide-[var(--cc-border)]">
            {(summary?.recent ?? []).map((donation: RecentDonation) => (
              <li key={donation.id} className="flex items-center justify-between px-5 py-3 text-sm">
                <div>
                  <p className="font-medium">
                    {donation.donorFirstName
                      ? `${donation.donorFirstName} ${donation.donorLastName ?? ''}`
                      : 'Anonymous'}
                  </p>
                  <p className="text-xs text-[var(--cc-text-muted)]">
                    {donation.fundName} · {donation.channel.replace('_', ' ')} · {donation.donationDate}
                  </p>
                </div>
                <span className="font-semibold tabular-nums text-brand">
                  {formatMoney(toMinorUnits(donation.amount))}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}
