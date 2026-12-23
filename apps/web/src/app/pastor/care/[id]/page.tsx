import { notFound, redirect } from 'next/navigation';
import { Lock } from 'lucide-react';
import { getServerSession } from '@/lib/session';
import { serverApi } from '@/lib/server-api';
import { Badge, Card, CardHeader, PageHeader, statusTone } from '@church-connect/ui';
import { AddNoteForm } from '@/components/add-note-form';

export default async function CaseDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession();
  if (!session) redirect('/login?next=/pastor/care');
  const { id } = await params;
  const api = await serverApi();

  let detail: Awaited<ReturnType<typeof api.pastoral.caseDetail>> | null = null;
  try {
    detail = await api.pastoral.caseDetail(id);
  } catch {
    detail = null;
  }
  if (!detail) notFound();

  return (
    <div>
      <PageHeader
        title={detail.title}
        description={`${detail.memberFirstName} ${detail.memberLastName} · ${detail.category} · opened ${new Date(detail.openedAt).toLocaleDateString('en-KE')}`}
        actions={<Badge tone={statusTone(detail.status === 'in_progress' ? 'pending' : detail.status === 'closed' ? 'inactive' : 'active')}>{detail.status.replace('_', ' ')}</Badge>}
      />

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-6">
          <Card>
            <CardHeader
              title={`Confidential notes (${detail.notes.length})`}
              description="Decrypted for the pastoral team only"
              action={<Lock size={15} className="text-brand" />}
            />
            <ul className="divide-y divide-[var(--cc-border)]">
              {detail.notes.map((note) => (
                <li key={note.id} className="px-5 py-4">
                  <p className="text-sm text-[var(--cc-text)]">{note.content}</p>
                  <p className="text-xs text-[var(--cc-text-subtle)] mt-2">
                    {note.author} · {new Date(note.createdAt).toLocaleString('en-KE', { dateStyle: 'medium', timeStyle: 'short' })}
                  </p>
                </li>
              ))}
              {detail.notes.length === 0 ? (
                <li className="px-5 py-8 text-center text-sm text-[var(--cc-text-muted)]">No notes recorded yet.</li>
              ) : null}
            </ul>
          </Card>

          <AddNoteForm caseId={detail.id} />
        </div>

        <Card>
          <CardHeader title="Visits" description="Scheduled and completed" />
          <ul className="divide-y divide-[var(--cc-border)]">
            {detail.visits.map((visit) => (
              <li key={visit.id} className="flex items-center justify-between px-5 py-3 text-sm">
                <div>
                  <p className="font-medium capitalize">{visit.visitType.replace('_', ' ')}</p>
                  <p className="text-xs text-[var(--cc-text-muted)] mt-0.5">
                    {new Date(visit.scheduledAt).toLocaleString('en-KE', { dateStyle: 'medium', timeStyle: 'short' })}
                    {visit.notes ? ` · ${visit.notes}` : ''}
                  </p>
                </div>
                <Badge tone={visit.completedAt ? 'success' : 'warning'}>
                  {visit.completedAt ? 'completed' : 'scheduled'}
                </Badge>
              </li>
            ))}
            {detail.visits.length === 0 ? (
              <li className="px-5 py-8 text-center text-sm text-[var(--cc-text-muted)]">No visits on this case.</li>
            ) : null}
          </ul>
        </Card>
      </div>
    </div>
  );
}
