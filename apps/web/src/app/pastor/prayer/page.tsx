import { redirect } from 'next/navigation';
import { getServerSession } from '@/lib/session';
import { serverApi } from '@/lib/server-api';
import { Badge, Card, CardHeader, PageHeader, statusTone } from '@church-connect/ui';

export const metadata = { title: 'Prayer' };

export default async function PrayerPage() {
  const session = await getServerSession();
  if (!session) redirect('/login?next=/pastor/prayer');
  const api = await serverApi();

  const [open, answered] = await Promise.all([
    api.prayer.list({ status: 'open' }).catch(() => ({ items: [] })),
    api.prayer.list({ status: 'answered' }).catch(() => ({ items: [] })),
  ]);

  const visibilityTone = (v: string) => (v === 'public' ? 'brand' : v === 'members' ? 'neutral' : 'warning');

  return (
    <div>
      <PageHeader
        title="Prayer requests"
        description="Standing with the congregation in prayer. Visibility and anonymity are honoured."
      />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title={`Open (${open.items.length})`} description="Awaiting God's answer" />
          <ul className="divide-y divide-[var(--cc-border)]">
            {open.items.map((prayer) => (
              <li key={prayer.id} className="flex items-start justify-between gap-3 px-5 py-4 text-sm">
                <div className="min-w-0">
                  <p className="font-medium">{prayer.title}</p>
                  <p className="text-[var(--cc-text-muted)] mt-0.5 line-clamp-2">{prayer.content}</p>
                  <div className="flex items-center gap-2 mt-1.5">
                    <Badge tone={visibilityTone(prayer.visibility)}>{prayer.visibility.replace('_', ' ')}</Badge>
                    <span className="text-xs text-[var(--cc-text-subtle)]">
                      {prayer.isAnonymous ? 'Anonymous' : `${prayer.submitterFirstName ?? ''} ${prayer.submitterLastName ?? ''}`} · {prayer.prayedForCount} prayed
                    </span>
                  </div>
                </div>
                <MarkAnswered prayerId={prayer.id} />
              </li>
            ))}
            {open.items.length === 0 ? (
              <li className="px-5 py-8 text-center text-sm text-[var(--cc-text-muted)]">No open requests.</li>
            ) : null}
          </ul>
        </Card>

        <Card>
          <CardHeader title={`Answered (${answered.items.length})`} description="Testimonies of God's faithfulness" />
          <ul className="divide-y divide-[var(--cc-border)]">
            {answered.items.slice(0, 10).map((prayer) => (
              <li key={prayer.id} className="px-5 py-3.5 text-sm">
                <p className="font-medium">{prayer.title}</p>
                <p className="text-xs text-[var(--cc-text-muted)] mt-0.5 line-clamp-1">{prayer.content}</p>
              </li>
            ))}
            {answered.items.length === 0 ? (
              <li className="px-5 py-8 text-center text-sm text-[var(--cc-text-muted)]">No answered requests yet.</li>
            ) : null}
          </ul>
        </Card>
      </div>
    </div>
  );
}

import { MarkAnswered } from '@/components/mark-answered';
