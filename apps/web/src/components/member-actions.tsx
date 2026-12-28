'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Archive, Loader2, Pencil, X } from 'lucide-react';
import { Button, Card, FormField, Input } from '@church-connect/ui';
import { MEMBER_STATUSES } from '@church-connect/types';
import { browserApi } from '@/lib/api';

export interface EditableMember {
  id: string;
  firstName: string;
  lastName: string;
  gender: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  status: string;
  notes: string | null;
}

export function MemberActions({ member }: { member: EditableMember }) {
  const router = useRouter();
  const api = useMemo(() => browserApi(), []);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [firstName, setFirstName] = useState(member.firstName);
  const [lastName, setLastName] = useState(member.lastName);
  const [phone, setPhone] = useState(member.phone ?? '');
  const [email, setEmail] = useState(member.email ?? '');
  const [address, setAddress] = useState(member.address ?? '');
  const [status, setStatus] = useState(member.status);
  const [notes, setNotes] = useState(member.notes ?? '');

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.members.update(member.id, {
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        phone: phone.trim() || undefined,
        email: email.trim() || undefined,
        address: address.trim() || undefined,
        status,
        notes: notes.trim() || undefined,
      });
      setEditing(false);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update member.');
    } finally {
      setBusy(false);
    }
  }

  async function archive() {
    if (!window.confirm(`Archive ${member.firstName} ${member.lastName}? Their giving, receipt and attendance history will be preserved.`)) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.members.archive(member.id);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not archive member.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <Button size="sm" variant="outline" onClick={() => setEditing((v) => !v)} disabled={busy}>
          {editing ? <X size={14} /> : <Pencil size={14} />}
          {editing ? 'Cancel' : 'Edit'}
        </Button>
        {member.status !== 'inactive' ? (
          <Button size="sm" variant="outline" onClick={archive} disabled={busy}>
            {busy ? <Loader2 size={14} className="animate-spin" /> : <Archive size={14} />}
            Archive
          </Button>
        ) : null}
      </div>

      {error && !editing ? <p role="alert" className="text-sm text-[var(--cc-danger)]">{error}</p> : null}

      {editing ? (
        <Card className="p-5 mt-3 max-w-xl">
          <form onSubmit={save} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <FormField label="First name">
                <Input value={firstName} onChange={(e) => setFirstName(e.target.value)} required />
              </FormField>
              <FormField label="Last name">
                <Input value={lastName} onChange={(e) => setLastName(e.target.value)} required />
              </FormField>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <FormField label="Phone">
                <Input value={phone} onChange={(e) => setPhone(e.target.value)} />
              </FormField>
              <FormField label="Email">
                <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
              </FormField>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <FormField label="Address">
                <Input value={address} onChange={(e) => setAddress(e.target.value)} />
              </FormField>
              <FormField label="Status">
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                  className="w-full text-sm rounded-[var(--cc-radius)] border border-[var(--cc-border)] bg-[var(--cc-surface)] px-3 py-2"
                >
                  {MEMBER_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {s.replace('_', ' ')}
                    </option>
                  ))}
                </select>
              </FormField>
            </div>
            <FormField label="Notes">
              <Input value={notes} onChange={(e) => setNotes(e.target.value)} />
            </FormField>
            {error ? <p role="alert" className="text-sm text-[var(--cc-danger)]">{error}</p> : null}
            <div className="flex items-center gap-2 pt-1">
              <Button size="sm" type="submit" disabled={busy}>
                {busy ? <Loader2 size={14} className="animate-spin" /> : null}
                Save changes
              </Button>
              <Button size="sm" variant="outline" type="button" onClick={() => setEditing(false)} disabled={busy}>
                Cancel
              </Button>
            </div>
          </form>
        </Card>
      ) : null}
    </div>
  );
}
