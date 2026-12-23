'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { Button, Card, CardHeader, FormField, Select } from '@church-connect/ui';
import { browserApi } from '@/lib/api';

/** Pick a service + date, then open (or create) the session for recording. */
export function StartSessionForm({ services }: { services: { id: string; name: string }[] }) {
  const router = useRouter();
  const api = browserApi();
  const today = new Date().toISOString().slice(0, 10);
  const [serviceId, setServiceId] = useState(services[0]?.id ?? '');
  const [sessionDate, setSessionDate] = useState(today);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const session = await api.attendance.createSession({ serviceId, sessionDate });
      router.push(`/admin/attendance/${session.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start the session.');
      setBusy(false);
    }
  }

  return (
    <Card className="max-w-md">
      <CardHeader title="Take attendance" description="Choose the service and date" />
      <form onSubmit={handleSubmit} className="p-5 space-y-4">
        <FormField label="Service" htmlFor="serviceId">
          <Select id="serviceId" value={serviceId} onChange={(e) => setServiceId(e.target.value)}>
            {services.map((service) => (
              <option key={service.id} value={service.id}>
                {service.name}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField label="Date" htmlFor="sessionDate">
          <input
            id="sessionDate"
            type="date"
            value={sessionDate}
            onChange={(e) => setSessionDate(e.target.value)}
            className="w-full rounded-[var(--cc-radius)] border border-[var(--cc-border)] bg-white px-3 py-2 text-sm"
          />
        </FormField>
        {error ? <p className="text-sm text-[var(--cc-danger)]">{error}</p> : null}
        <Button type="submit" block disabled={busy || !serviceId}>
          {busy ? <Loader2 size={16} className="animate-spin" /> : null} Open session
        </Button>
      </form>
    </Card>
  );
}
