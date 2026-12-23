'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { CheckCircle2, Loader2 } from 'lucide-react';
import { Button, Card, CardHeader } from '@church-connect/ui';
import { browserApi } from '@/lib/api';

interface FollowupRow {
  id: string;
  status: string;
  dueAt: string | null;
  notes: string | null;
  visitorFirstName: string;
  visitorLastName: string;
  visitorPhone: string | null;
}

export function FollowupQueue({ followups }: { followups: FollowupRow[] }) {
  const router = useRouter();
  const api = browserApi();
  const [busyId, setBusyId] = useState<string | null>(null);

  async function complete(id: string) {
    setBusyId(id);
    try {
      await api.visitors.completeFollowup(id, 'Completed from the visitors board.');
      router.refresh();
    } finally {
      setBusyId(null);
    }
  }

  const pending = followups.filter((f) => f.status === 'pending');
  const done = followups.filter((f) => f.status !== 'pending');

  return (
    <Card>
      <CardHeader
        title={`Follow-up queue (${pending.length} pending)`}
        description="Newcomer care tasks — welcome within three days"
      />
      {followups.length === 0 ? (
        <p className="px-5 py-8 text-center text-sm text-[var(--cc-text-muted)]">
          No follow-ups right now. Well done!
        </p>
      ) : (
        <ul className="divide-y divide-[var(--cc-border)]">
          {[...pending, ...done].map((followup) => (
            <li key={followup.id} className="flex items-center justify-between gap-4 px-5 py-3.5">
              <div className="min-w-0">
                <p className={`font-medium ${followup.status !== 'pending' ? 'line-through opacity-60' : ''}`}>
                  {followup.visitorFirstName} {followup.visitorLastName}
                </p>
                <p className="text-xs text-[var(--cc-text-muted)]">
                  {followup.visitorPhone ?? 'no phone'} · due {followup.dueAt ?? '—'}
                </p>
              </div>
              {followup.status === 'pending' ? (
                <Button size="sm" variant="outline" disabled={busyId === followup.id} onClick={() => complete(followup.id)}>
                  {busyId === followup.id ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                  Complete
                </Button>
              ) : (
                <span className="text-xs font-medium text-[var(--cc-success)]">
                  {followup.status === 'completed' ? 'Completed' : 'Cancelled'}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
