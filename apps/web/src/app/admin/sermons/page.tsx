import { redirect } from 'next/navigation';
import { getServerSession } from '@/lib/session';
import { serverApi } from '@/lib/server-api';
import { Badge, Card, CardHeader, DataTable, PageHeader } from '@church-connect/ui';
import { PublishSermonButton, NewSermonForm } from '@/components/sermon-actions';

export const metadata = { title: 'Sermons' };

interface SermonRow {
  id: string;
  title: string;
  description: string | null;
  scriptureRef: string | null;
  preachedAt: string;
  status: string;
  seriesTitle: string | null;
  speakerName: string | null;
  hasAudio: boolean;
}

export default async function SermonsPage() {
  const session = await getServerSession();
  if (!session) redirect('/login?next=/admin/sermons');
  const api = await serverApi();
  const canWrite = (session.permissions ?? []).includes('media:write');

  const sermons = await api.sermons.list().catch(() => ({ items: [] }));
  const rows: SermonRow[] = sermons.items;

  return (
    <div>
      <PageHeader
        title="Sermons & media"
        description="Publish sermon recordings to the public archive."
        actions={canWrite ? <NewSermonForm /> : null}
      />
      <Card>
        <CardHeader title={`${rows.length} sermons`} description="Drafts stay private; published sermons appear on the public site" />
        <DataTable<SermonRow>
          rows={rows}
          rowKey={(row) => row.id}
          columns={[
            {
              key: 'title',
              header: 'Sermon',
              render: (row) => (
                <div>
                  <p className="font-medium">{row.title}</p>
                  <p className="text-xs text-[var(--cc-text-muted)]">
                    {row.scriptureRef ?? '—'} · {row.seriesTitle ?? 'No series'}
                  </p>
                </div>
              ),
            },
            { key: 'speaker', header: 'Speaker', render: (row) => row.speakerName ?? '—' },
            { key: 'date', header: 'Preached', render: (row) => <span className="text-[var(--cc-text-muted)]">{new Date(row.preachedAt).toLocaleDateString('en-KE')}</span> },
            { key: 'audio', header: 'Audio', render: (row) => <Badge tone={row.hasAudio ? 'success' : 'neutral'}>{row.hasAudio ? 'attached' : 'none'}</Badge> },
            { key: 'status', header: 'Status', render: (row) => <Badge tone={row.status === 'published' ? 'success' : 'warning'}>{row.status}</Badge> },
            {
              key: 'actions',
              header: '',
              render: (row) =>
                row.status === 'draft' && canWrite ? <PublishSermonButton sermonId={row.id} /> : null,
            },
          ]}
        />
      </Card>
    </div>
  );
}
