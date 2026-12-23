'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, UserPlus } from 'lucide-react';
import { Button, Card, CardHeader, FormField, Input, Select, Textarea } from '@church-connect/ui';
import { browserApi } from '@/lib/api';

export function RecordVisitForm({ services }: { services: { id: string; name: string }[] }) {
  const router = useRouter();
  const api = browserApi();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({
    firstName: '',
    lastName: '',
    phone: '',
    serviceId: services[0]?.id ?? '',
    source: 'walk_in',
    notes: '',
  });

  function update(field: keyof typeof form) {
    return (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
      setForm((prev) => ({ ...prev, [field]: e.target.value }));
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await api.visitors.recordVisit({
        firstName: form.firstName,
        lastName: form.lastName,
        ...(form.phone ? { phone: form.phone } : {}),
        visitDate: new Date().toISOString().slice(0, 10),
        ...(form.serviceId ? { serviceId: form.serviceId } : {}),
        source: form.source,
        ...(form.notes ? { notes: form.notes } : {}),
      });
      router.refresh();
      setOpen(false);
      setForm((prev) => ({ ...prev, firstName: '', lastName: '', phone: '', notes: '' }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not record the visit.');
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <Button onClick={() => setOpen(true)}>
        <UserPlus size={16} /> Record visit
      </Button>
    );
  }

  return (
    <Card className="p-6 w-full max-w-lg">
      <CardHeader title="Record a first-time visitor" description="Creates a visitor record and a 3-day follow-up task" />
      <form onSubmit={handleSubmit} className="px-5 pb-5 space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <FormField label="First name" htmlFor="v-first">
            <Input id="v-first" required value={form.firstName} onChange={update('firstName')} />
          </FormField>
          <FormField label="Last name" htmlFor="v-last">
            <Input id="v-last" required value={form.lastName} onChange={update('lastName')} />
          </FormField>
        </div>
        <FormField label="Phone" htmlFor="v-phone">
          <Input id="v-phone" placeholder="+2547XXXXXXXX" value={form.phone} onChange={update('phone')} />
        </FormField>
        <div className="grid grid-cols-2 gap-3">
          <FormField label="Service" htmlFor="v-service">
            <Select id="v-service" value={form.serviceId} onChange={update('serviceId')}>
              {services.map((service) => (
                <option key={service.id} value={service.id}>
                  {service.name}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField label="How they found us" htmlFor="v-source">
            <Select id="v-source" value={form.source} onChange={update('source')}>
              <option value="walk_in">Walked in</option>
              <option value="invitation">Invited by someone</option>
              <option value="online">Found us online</option>
              <option value="event">At an event</option>
            </Select>
          </FormField>
        </div>
        <FormField label="Notes" htmlFor="v-notes">
          <Textarea id="v-notes" value={form.notes} onChange={update('notes')} />
        </FormField>
        {error ? <p className="text-sm text-[var(--cc-danger)]">{error}</p> : null}
        <div className="flex gap-2">
          <Button type="submit" disabled={busy}>
            {busy ? <Loader2 size={16} className="animate-spin" /> : null} Save visit
          </Button>
          <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
            Cancel
          </Button>
        </div>
      </form>
    </Card>
  );
}
