import { redirect } from 'next/navigation';
import { Clock, Megaphone, Send } from 'lucide-react';
import { getServerSession } from '@/lib/session';
import { serverApi } from '@/lib/server-api';
import { Badge, Card, CardHeader, DataTable, PageHeader, StatCard } from '@church-connect/ui';
import { AnnouncementForm, CampaignForm } from '@/components/comms-forms';

export const metadata = { title: 'Communication' };

interface CampaignRow {
  id: string;
  channel: string;
  title: string;
  body: string;
  status: string;
  recipientCount: number;
  sentCount: number;
  createdAt: string;
  sentAt: string | null;
}

export default async function CommsPage() {
  const session = await getServerSession();
  if (!session) redirect('/login?next=/admin/comms');
  const api = await serverApi();
  const canWrite = (session.permissions ?? []).includes('comms:write');

  const [announcements, campaigns, jobs] = await Promise.all([
    api.comms.announcements().catch(() => ({ items: [] })),
    api.comms.campaigns().catch(() => ({ items: [] })),
    api.comms.jobStats().catch(() => ({ queued: 0, processing: 0, failed: 0 })),
  ]);

  return (
    <div>
      <PageHeader
        title="Communication"
        description="Announcements and campaigns. Campaign dispatch runs on the background job queue."
        actions={
          <div className="flex gap-2">
            {canWrite ? <AnnouncementForm /> : null}
            {canWrite ? <CampaignForm /> : null}
          </div>
        }
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Job queue" value={jobs.queued} icon={<Clock size={20} />} tone="warning" hint={`${jobs.processing} processing · ${jobs.failed} failed`} />
        <StatCard label="Campaigns sent" value={campaigns.items.filter((c) => c.status === 'sent').length} icon={<Send size={20} />} tone="success" />
        <StatCard label="Announcements" value={announcements.items.length} icon={<Megaphone size={20} />} tone="info" />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Announcements" description="Published to the church (audience-scoped)" />
          <ul className="divide-y divide-[var(--cc-border)]">
            {announcements.items.map((announcement) => (
              <li key={announcement.id} className="px-5 py-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-medium">{announcement.title}</p>
                  <Badge tone="neutral">{announcement.audience}</Badge>
                </div>
                <p className="text-sm text-[var(--cc-text-muted)] mt-1">{announcement.body}</p>
                <p className="text-xs text-[var(--cc-text-subtle)] mt-1.5">
                  {new Date(announcement.publishedAt).toLocaleDateString('en-KE')}
                </p>
              </li>
            ))}
            {announcements.items.length === 0 ? (
              <li className="px-5 py-8 text-center text-sm text-[var(--cc-text-muted)]">No announcements.</li>
            ) : null}
          </ul>
        </Card>

        <Card>
          <CardHeader title="Campaigns" description="In-app delivery via the job worker (email/SMS adapters pending configuration)" />
          <DataTable<CampaignRow>
            rows={campaigns.items}
            rowKey={(row) => row.id}
            columns={[
              { key: 'title', header: 'Campaign', render: (row) => <span className="font-medium">{row.title}</span> },
              { key: 'channel', header: 'Channel', render: (row) => row.channel.replace('_', '-') },
              { key: 'recipients', header: 'Sent', render: (row) => <span className="tabular-nums">{row.sentCount}/{row.recipientCount}</span> },
              {
                key: 'status',
                header: 'Status',
                render: (row) => <Badge tone={row.status === 'sent' ? 'success' : row.status === 'queued' ? 'warning' : 'neutral'}>{row.status}</Badge>,
              },
            ]}
          />
        </Card>
      </div>
    </div>
  );
}
