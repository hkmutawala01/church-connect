'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, Save, Users } from 'lucide-react';
import { Button, Card, CardHeader, Input } from '@church-connect/ui';
import { browserApi } from '@/lib/api';

interface RosterEntry {
  id: string;
  firstName: string;
  lastName: string;
  membershipNumber: string;
  present: boolean;
}

/** Interactive attendance recorder: member checklist + headcount inputs. */
export function AttendanceRecorder({
  sessionId,
  serviceName,
  sessionDate,
  roster,
  initialHeadcounts,
}: {
  sessionId: string;
  serviceName: string;
  sessionDate: string;
  roster: RosterEntry[];
  initialHeadcounts: { category: string; count: number }[];
}) {
  const router = useRouter();
  const api = useMemo(() => browserApi(), []);
  const [present, setPresent] = useState<Set<string>>(new Set(roster.filter((r) => r.present).map((r) => r.id)));
  const [filter, setFilter] = useState('');
  const [headcounts, setHeadcounts] = useState<Record<string, number>>(() => {
    const initial: Record<string, number> = { men: 0, women: 0, children: 0, visitors: 0 };
    for (const entry of initialHeadcounts) initial[entry.category] = entry.count;
    return initial;
  });
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function toggle(id: string) {
    setPresent((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setSaved(false);
  }

  const filtered = filter
    ? roster.filter((r) =>
        `${r.firstName} ${r.lastName} ${r.membershipNumber}`.toLowerCase().includes(filter.toLowerCase()),
      )
    : roster;

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await api.attendance.submit(sessionId, {
        memberIds: [...present],
        headcounts: Object.entries(headcounts).map(([category, count]) => ({ category, count })),
      });
      setSaved(true);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save attendance.');
    } finally {
      setBusy(false);
    }
  }

  const headcountTotal = Object.values(headcounts).reduce((a, b) => a + b, 0);

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <Card className="lg:col-span-2">
        <CardHeader
          title={`${serviceName} — ${sessionDate}`}
          description={`${present.size} member${present.size === 1 ? '' : 's'} checked in`}
          action={
            <Input
              placeholder="Filter roster…"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              className="w-48"
            />
          }
        />
        <div className="max-h-[520px] overflow-y-auto divide-y divide-[var(--cc-border)]">
          {filtered.map((entry) => (
            <label
              key={entry.id}
              className="flex items-center gap-3 px-5 py-2.5 hover:bg-[var(--cc-surface-muted)]/50 cursor-pointer transition"
            >
              <input
                type="checkbox"
                checked={present.has(entry.id)}
                onChange={() => toggle(entry.id)}
                className="w-4 h-4 accent-[var(--tenant-primary)]"
              />
              <span className={`text-sm flex-1 ${present.has(entry.id) ? 'font-medium' : ''}`}>
                {entry.lastName}, {entry.firstName}
              </span>
              <span className="text-xs text-[var(--cc-text-subtle)]">{entry.membershipNumber}</span>
            </label>
          ))}
          {filtered.length === 0 ? (
            <p className="px-5 py-8 text-center text-sm text-[var(--cc-text-muted)]">No matching people.</p>
          ) : null}
        </div>
      </Card>

      <div className="space-y-6">
        <Card>
          <CardHeader title="Headcounts" description="Attendees without member records" />
          <div className="p-5 space-y-3">
            {(['men', 'women', 'children', 'visitors'] as const).map((category) => (
              <div key={category} className="flex items-center justify-between">
                <span className="text-sm capitalize text-[var(--cc-text-muted)]">{category}</span>
                <Input
                  type="number"
                  min={0}
                  value={headcounts[category]}
                  onChange={(e) => {
                    setHeadcounts((prev) => ({ ...prev, [category]: Number(e.target.value) || 0 }));
                    setSaved(false);
                  }}
                  className="w-24 text-right"
                />
              </div>
            ))}
            <div className="pt-3 border-t border-[var(--cc-border)] flex items-center justify-between text-sm font-semibold">
              <span className="flex items-center gap-1.5">
                <Users size={15} /> Total (incl. members)
              </span>
              <span className="tabular-nums">{present.size + headcountTotal}</span>
            </div>
          </div>
        </Card>

        <Card className="p-5">
          <Button block onClick={save} disabled={busy}>
            {busy ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
            Save attendance
          </Button>
          {saved ? <p className="mt-2 text-sm text-[var(--cc-success)] text-center">Saved.</p> : null}
          {error ? <p className="mt-2 text-sm text-[var(--cc-danger)] text-center">{error}</p> : null}
        </Card>
      </div>
    </div>
  );
}
