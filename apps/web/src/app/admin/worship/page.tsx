import { redirect } from 'next/navigation';
import { getServerSession } from '@/lib/session';
import { serverApi } from '@/lib/server-api';
import { Badge, Card, CardHeader, DataTable, PageHeader } from '@church-connect/ui';
import { AddSongToPlan, MarkReadyButton, NewPlanForm } from '@/components/worship-actions';

export const metadata = { title: 'Worship planning' };

interface PlanRow {
  id: string;
  title: string;
  planDate: string;
  status: string;
  notes: string | null;
  branchName: string | null;
  serviceName: string | null;
  songCount: number;
  teamCount: number;
}

interface SongRow {
  id: string;
  title: string;
  author: string | null;
  theme: string | null;
  usualKey: string | null;
  lastUsedAt: string | null;
  timesUsed: number;
}

export default async function WorshipPage() {
  const session = await getServerSession();
  if (!session) redirect('/login?next=/admin/worship');
  const api = await serverApi();
  const canWrite = (session.permissions ?? []).includes('worship:write');

  const plans = await api.worship.plans().catch(() => ({ items: [] as PlanRow[] }));
  const songs = await api.worship.songs().catch(() => ({ items: [] as SongRow[] }));
  const rows: PlanRow[] = plans.items;
  const latestOpenPlan = rows.find((r) => r.status !== 'completed');
  const latestPlanDetail = latestOpenPlan
    ? await api.worship.planDetail(latestOpenPlan.id).catch(() => null)
    : null;

  return (
    <div>
      <PageHeader
        title="Worship planning"
        description="Plan services: running order, songs and team assignments."
        actions={canWrite ? <NewPlanForm /> : null}
      />

      {latestPlanDetail ? (
        <Card className="mb-6">
          <CardHeader
            title={`${latestPlanDetail.title} — ${latestPlanDetail.planDate}`}
            description={`${latestPlanDetail.songs.length} songs · ${latestPlanDetail.team.length} team members${latestPlanDetail.branchName ? ` · ${latestPlanDetail.branchName}` : ''}`}
            action={
              canWrite && latestPlanDetail.status === 'draft' ? (
                <div className="flex items-center gap-2">
                  <AddSongToPlan planId={latestPlanDetail.id} songs={songs.items.map((s) => ({ id: s.id, title: s.title }))} />
                  <MarkReadyButton planId={latestPlanDetail.id} />
                </div>
              ) : null
            }
          />
          <div className="grid gap-6 p-5 md:grid-cols-2">
            <div>
              <h3 className="text-sm font-semibold mb-3">Running order</h3>
              {latestPlanDetail.songs.length === 0 ? (
                <p className="text-sm text-[var(--cc-text-muted)]">No songs added yet.</p>
              ) : (
                <ol className="space-y-2">
                  {latestPlanDetail.songs.map((s) => (
                    <li key={s.id} className="flex items-center justify-between rounded-md border border-[var(--cc-border)] px-3 py-2 text-sm">
                      <span>
                        <span className="text-[var(--cc-text-muted)] mr-2">{s.position}.</span>
                        {s.title}
                        {s.author ? <span className="text-[var(--cc-text-muted)]"> — {s.author}</span> : null}
                      </span>
                      {s.songKey ? <Badge tone="neutral">key {s.songKey}</Badge> : null}
                    </li>
                  ))}
                </ol>
              )}
            </div>
            <div>
              <h3 className="text-sm font-semibold mb-3">Team</h3>
              {latestPlanDetail.team.length === 0 ? (
                <p className="text-sm text-[var(--cc-text-muted)]">No team assigned yet.</p>
              ) : (
                <ul className="space-y-2">
                  {latestPlanDetail.team.map((m) => (
                    <li key={m.id} className="flex items-center justify-between rounded-md border border-[var(--cc-border)] px-3 py-2 text-sm">
                      <span>{m.memberName}</span>
                      <Badge tone="info">{m.role.replace(/_/g, ' ')}</Badge>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </Card>
      ) : null}

      <Card>
        <CardHeader title={`${rows.length} service plans`} description="Plans are visible to worship teams and pastors" />
        <DataTable<PlanRow>
          rows={rows}
          rowKey={(row) => row.id}
          columns={[
            {
              key: 'title',
              header: 'Plan',
              render: (row) => (
                <div>
                  <p className="font-medium">{row.title}</p>
                  <p className="text-xs text-[var(--cc-text-muted)]">
                    {row.branchName ?? 'All branches'}
                    {row.serviceName ? ` · ${row.serviceName}` : ''}
                  </p>
                </div>
              ),
            },
            { key: 'date', header: 'Date', render: (row) => <span className="text-[var(--cc-text-muted)]">{row.planDate}</span> },
            { key: 'songs', header: 'Songs', render: (row) => row.songCount },
            { key: 'team', header: 'Team', render: (row) => row.teamCount },
            {
              key: 'status',
              header: 'Status',
              render: (row) => (
                <Badge tone={row.status === 'ready' ? 'success' : row.status === 'completed' ? 'neutral' : 'warning'}>
                  {row.status}
                </Badge>
              ),
            },
          ]}
        />
      </Card>

      <Card className="mt-6">
        <CardHeader title={`Song library — ${songs.items.length} songs`} description="Shared across all service plans" />
        <DataTable<SongRow>
          rows={songs.items}
          rowKey={(row) => row.id}
          columns={[
            {
              key: 'title',
              header: 'Song',
              render: (row) => (
                <div>
                  <p className="font-medium">{row.title}</p>
                  {row.author ? <p className="text-xs text-[var(--cc-text-muted)]">{row.author}</p> : null}
                </div>
              ),
            },
            { key: 'theme', header: 'Theme', render: (row) => row.theme ?? '—' },
            { key: 'key', header: 'Usual key', render: (row) => row.usualKey ?? '—' },
            { key: 'used', header: 'Times used', render: (row) => row.timesUsed },
            {
              key: 'lastUsed',
              header: 'Last used',
              render: (row) =>
                row.lastUsedAt ? (
                  <span className="text-[var(--cc-text-muted)]">{new Date(row.lastUsedAt).toLocaleDateString('en-KE')}</span>
                ) : (
                  '—'
                ),
            },
          ]}
        />
      </Card>
    </div>
  );
}
