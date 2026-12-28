import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Layers, Users } from 'lucide-react';
import { getServerSession } from '@/lib/session';
import { serverApi } from '@/lib/server-api';
import { Badge, Card, CardHeader, PageHeader, StatCard } from '@church-connect/ui';

export const metadata = { title: 'Ministries' };

export default async function MinistriesPage() {
  const session = await getServerSession();
  if (!session) redirect('/login?next=/admin/ministries');
  const api = await serverApi();

  const ministries = await api.ministries.list().catch(() => ({ items: [] }));

  return (
    <div>
      <PageHeader
        title="Ministries"
        description="Departments and their serving teams. Small groups have their own directory."
      />

      <div className="grid gap-4 sm:grid-cols-2 mb-6">
        <StatCard label="Ministries" value={ministries.items.length} icon={<Layers size={20} />} tone="brand" />
        <StatCard
          label="Total serving"
          value={ministries.items.reduce((sum, m) => sum + m.memberCount, 0)}
          icon={<Users size={20} />}
          tone="success"
        />
      </div>

      <Card>
        <CardHeader
          title={`Ministries (${ministries.items.length})`}
          description="Click a ministry to view its team and detail"
          action={
            <Link href="/admin/groups" className="text-sm font-medium text-brand">
              Small groups →
            </Link>
          }
        />
        <ul className="divide-y divide-[var(--cc-border)]">
          {ministries.items.map((ministry) => (
            <li key={ministry.id}>
              <Link
                href={`/admin/ministries/${ministry.id}`}
                className="flex items-center justify-between px-5 py-3.5 hover:bg-[var(--cc-surface-muted)]/50 transition"
              >
                <div>
                  <p className="font-medium">{ministry.name}</p>
                  <p className="text-xs text-[var(--cc-text-muted)] mt-0.5">
                    Led by {ministry.leaderName ?? '—'}
                  </p>
                </div>
                <Badge tone="brand">{ministry.memberCount} serving</Badge>
              </Link>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
