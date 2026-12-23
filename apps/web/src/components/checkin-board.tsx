'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { BadgeCheck, Loader2, LogIn, LogOut } from 'lucide-react';
import { Badge, Button, Card, CardHeader, Input } from '@church-connect/ui';
import { browserApi } from '@/lib/api';

interface CheckinRow {
  id: string;
  checkedInAt: string;
  checkedOutAt: string | null;
  releasedTo: string | null;
  releaseVerification: string | null;
  codeIssued: boolean;
  childFirstName: string;
  childLastName: string;
  classroomName: string | null;
}

/**
 * Today's secure check-in board (one-time pickup codes).
 *
 * Check-in issues the guardian's 6-digit code — shown exactly once, to be
 * handed over like a claim ticket. Check-out releases the child ONLY
 * against that code; a typed name or phone number is never authorization.
 */
export function CheckinBoard({
  childrenList,
  classrooms,
  initialCheckins,
  canWrite,
}: {
  childrenList: { id: string; name: string }[];
  classrooms: { id: string; name: string }[];
  initialCheckins: CheckinRow[];
  canWrite: boolean;
}) {
  const router = useRouter();
  const api = useMemo(() => browserApi(), []);

  const [childId, setChildId] = useState('');
  const [classroomId, setClassroomId] = useState('');
  const [issued, setIssued] = useState<{ code: string; expiresAt: string; child: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [checkoutFor, setCheckoutFor] = useState<string | null>(null);
  const [pickupCode, setPickupCode] = useState('');
  const [collectedByName, setCollectedByName] = useState('');
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [released, setReleased] = useState<string | null>(null);

  const open = initialCheckins.filter((row) => !row.checkedOutAt);
  const closed = initialCheckins.filter((row) => row.checkedOutAt);

  async function checkIn() {
    if (!childId) return;
    setBusy(true);
    setError(null);
    setIssued(null);
    try {
      const res = await api.childrenRegistry.checkin({
        childId,
        classroomId: classroomId || undefined,
      });
      const child = childrenList.find((c) => c.id === childId);
      setIssued({ code: res.pickupCode, expiresAt: res.pickupCodeExpiresAt, child: child?.name ?? 'Child' });
      setChildId('');
      setClassroomId('');
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not check the child in.');
    } finally {
      setBusy(false);
    }
  }

  async function checkOut(checkinId: string) {
    setBusy(true);
    setCheckoutError(null);
    try {
      await api.childrenRegistry.checkout(checkinId, {
        pickupCode: pickupCode.trim(),
        collectedByName: collectedByName.trim() || undefined,
      });
      const row = open.find((r) => r.id === checkinId);
      setReleased(`${row?.childFirstName ?? 'Child'} released — code used once and invalidated.`);
      setCheckoutFor(null);
      setPickupCode('');
      setCollectedByName('');
      router.refresh();
    } catch (err) {
      setCheckoutError(err instanceof Error ? err.message : 'Wrong or expired pickup code.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="mt-6">
      <CardHeader
        title={`Today's check-in board (${open.length} in care)`}
        description="Check-in issues the guardian's one-time code · check-out requires it back"
        action={<BadgeCheck size={15} className="text-brand" />}
      />

      {canWrite ? (
        <div className="p-5 pt-0 space-y-4">
          <div className="grid gap-3 sm:grid-cols-[2fr_2fr_auto] items-end">
            <label className="block text-sm">
              <span className="text-[var(--cc-text-muted)]">Child</span>
              <select
                value={childId}
                onChange={(e) => setChildId(e.target.value)}
                className="mt-1 w-full rounded-[var(--cc-radius)] border border-[var(--cc-border)] bg-[var(--cc-surface)] px-3 py-2 text-sm"
              >
                <option value="">Select child…</option>
                {childrenList.map((child) => (
                  <option key={child.id} value={child.id}>{child.name}</option>
                ))}
              </select>
            </label>
            <label className="block text-sm">
              <span className="text-[var(--cc-text-muted)]">Classroom (optional)</span>
              <select
                value={classroomId}
                onChange={(e) => setClassroomId(e.target.value)}
                className="mt-1 w-full rounded-[var(--cc-radius)] border border-[var(--cc-border)] bg-[var(--cc-surface)] px-3 py-2 text-sm"
              >
                <option value="">Unassigned</option>
                {classrooms.map((classroom) => (
                  <option key={classroom.id} value={classroom.id}>{classroom.name}</option>
                ))}
              </select>
            </label>
            <Button onClick={checkIn} disabled={busy || !childId}>
              {busy ? <Loader2 size={14} className="animate-spin" /> : <LogIn size={14} />}
              Check in
            </Button>
          </div>

          {issued ? (
            <div className="rounded-[var(--cc-radius)] border border-[var(--cc-success)] bg-[var(--cc-success-bg)] p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-[var(--cc-success)]">
                Give this code to {issued.child}&apos;s guardian — shown once
              </p>
              <p className="mt-1 font-heading text-4xl font-bold tracking-[0.3em]">{issued.code}</p>
              <p className="mt-1 text-xs text-[var(--cc-text-muted)]">
                Valid until {new Date(issued.expiresAt).toLocaleTimeString('en-KE', { hour: '2-digit', minute: '2-digit' })} · single use · keep it off shared screens
              </p>
            </div>
          ) : null}

          {error ? <p className="text-sm text-[var(--cc-danger)]">{error}</p> : null}
          {released ? <p className="text-sm text-[var(--cc-success)]">{released}</p> : null}
        </div>
      ) : null}

      <div className="divide-y divide-[var(--cc-border)]">
        {open.map((row) => (
          <div key={row.id} className="px-5 py-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm font-medium">
                  {row.childFirstName} {row.childLastName}
                  <span className="text-[var(--cc-text-muted)]"> · {row.classroomName ?? 'Unassigned'}</span>
                </p>
                <p className="text-xs text-[var(--cc-text-subtle)]">
                  In care since {new Date(row.checkedInAt).toLocaleTimeString('en-KE', { hour: '2-digit', minute: '2-digit' })}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Badge tone={row.codeIssued ? 'success' : 'warning'}>
                  {row.codeIssued ? 'code on file' : 'no code'}
                </Badge>
                {canWrite ? (
                  <Button variant="outline" size="sm" onClick={() => { setCheckoutFor(checkoutFor === row.id ? null : row.id); setCheckoutError(null); }}>
                    <LogOut size={14} />
                    Check out
                  </Button>
                ) : null}
              </div>
            </div>

            {checkoutFor === row.id ? (
              <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_2fr_auto] items-end rounded-[var(--cc-radius)] bg-[var(--cc-surface-muted)] p-3">
                <label className="block text-sm">
                  <span className="text-[var(--cc-text-muted)]">Guardian&apos;s code</span>
                  <Input
                    value={pickupCode}
                    onChange={(e) => setPickupCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="6 digits"
                    inputMode="numeric"
                    className="mt-1"
                  />
                </label>
                <label className="block text-sm">
                  <span className="text-[var(--cc-text-muted)]">Collected by (name, for the record)</span>
                  <Input
                    value={collectedByName}
                    onChange={(e) => setCollectedByName(e.target.value)}
                    placeholder="e.g. Carol Mwangi"
                    className="mt-1"
                  />
                </label>
                <Button onClick={() => checkOut(row.id)} disabled={busy || pickupCode.length !== 6}>
                  {busy ? <Loader2 size={14} className="animate-spin" /> : <BadgeCheck size={14} />}
                  Release
                </Button>
                {checkoutError ? <p className="text-sm text-[var(--cc-danger)] sm:col-span-3">{checkoutError}</p> : null}
              </div>
            ) : null}
          </div>
        ))}
        {open.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-[var(--cc-text-muted)]">No children in care right now.</p>
        ) : null}
      </div>

      {closed.length > 0 ? (
        <div className="border-t border-[var(--cc-border)] px-5 py-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-[var(--cc-text-subtle)] mb-2">
            Released today
          </p>
          <ul className="space-y-1">
            {closed.map((row) => (
              <li key={row.id} className="text-sm text-[var(--cc-text-muted)]">
                {row.childFirstName} {row.childLastName} → {row.releasedTo ?? 'recorded collector'}
                <span className="text-[var(--cc-text-subtle)]"> · {row.releaseVerification ?? '—'}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </Card>
  );
}
