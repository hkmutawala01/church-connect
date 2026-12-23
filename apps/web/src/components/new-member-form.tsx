'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { Button, Card, FormField, Input, Select, Textarea } from '@church-connect/ui';
import { browserApi } from '@/lib/api';

export function NewMemberForm({ branches }: { branches: { id: string; name: string }[] }) {
  const router = useRouter();
  const api = browserApi();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({
    firstName: '',
    lastName: '',
    gender: '',
    phone: '',
    email: '',
    address: '',
    branchId: '',
    status: 'member',
    joinedAt: new Date().toISOString().slice(0, 10),
    notes: '',
  });

  function update(field: keyof typeof form) {
    return (
      e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>,
    ) => setForm((prev) => ({ ...prev, [field]: e.target.value }));
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const created = await api.members.create({
        firstName: form.firstName,
        lastName: form.lastName,
        ...(form.gender ? { gender: form.gender } : {}),
        ...(form.phone ? { phone: form.phone } : {}),
        ...(form.email ? { email: form.email } : {}),
        ...(form.address ? { address: form.address } : {}),
        ...(form.branchId ? { branchId: form.branchId } : {}),
        status: form.status,
        joinedAt: form.joinedAt,
        ...(form.notes ? { notes: form.notes } : {}),
      });
      router.push(`/admin/members/${created.id}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the member.');
      setBusy(false);
    }
  }

  return (
    <Card className="p-6 max-w-2xl">
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid sm:grid-cols-2 gap-4">
          <FormField label="First name" htmlFor="firstName">
            <Input id="firstName" required value={form.firstName} onChange={update('firstName')} />
          </FormField>
          <FormField label="Last name" htmlFor="lastName">
            <Input id="lastName" required value={form.lastName} onChange={update('lastName')} />
          </FormField>
          <FormField label="Gender" htmlFor="gender">
            <Select id="gender" value={form.gender} onChange={update('gender')}>
              <option value="">—</option>
              <option value="male">Male</option>
              <option value="female">Female</option>
            </Select>
          </FormField>
          <FormField label="Phone" htmlFor="phone">
            <Input id="phone" placeholder="+2547XXXXXXXX" value={form.phone} onChange={update('phone')} />
          </FormField>
          <FormField label="Email" htmlFor="email">
            <Input id="email" type="email" value={form.email} onChange={update('email')} />
          </FormField>
          <FormField label="Branch" htmlFor="branchId">
            <Select id="branchId" value={form.branchId} onChange={update('branchId')}>
              <option value="">Unassigned</option>
              {branches.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {branch.name}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField label="Membership status" htmlFor="status">
            <Select id="status" value={form.status} onChange={update('status')}>
              <option value="member">Member</option>
              <option value="regular_attender">Regular attender</option>
              <option value="visitor">Visitor</option>
            </Select>
          </FormField>
          <FormField label="Joined date" htmlFor="joinedAt">
            <Input id="joinedAt" type="date" value={form.joinedAt} onChange={update('joinedAt')} />
          </FormField>
        </div>
        <FormField label="Address" htmlFor="address">
          <Input id="address" value={form.address} onChange={update('address')} />
        </FormField>
        <FormField label="Notes" htmlFor="notes" hint="Visible to members:read permission holders only.">
          <Textarea id="notes" value={form.notes} onChange={update('notes')} />
        </FormField>
        {error ? <p className="text-sm text-[var(--cc-danger)]">{error}</p> : null}
        <div className="flex gap-2">
          <Button type="submit" disabled={busy}>
            {busy ? <Loader2 size={16} className="animate-spin" /> : null} Save member
          </Button>
          <Button type="button" variant="ghost" onClick={() => router.push('/admin/members')}>
            Cancel
          </Button>
        </div>
      </form>
    </Card>
  );
}
