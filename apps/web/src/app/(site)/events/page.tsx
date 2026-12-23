import { CalendarDays, MapPin } from 'lucide-react';
import { resolvePublicTenant } from '@/lib/tenant';
import { Card, EmptyState, buttonClasses } from '@church-connect/ui';

export const metadata = { title: 'Events' };

function formatDate(iso: string) {
  return new Date(iso).toLocaleString('en-KE', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit',
  });
}

async function fetchPublicEvents(slug: string) {
  const { createApiClient } = await import('@church-connect/api-client');
  const client = createApiClient({
    baseUrl: process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:4000/v1',
    fetchImpl: (input, init) => fetch(input, { ...init, cache: 'no-store' }),
  });
  return client.public.tenantEvents(slug);
}

export default async function PublicEventsPage() {
  const tenant = await resolvePublicTenant();
  const name = tenant.info?.tenant.name ?? 'Church Connect';

  let events: Awaited<ReturnType<typeof fetchPublicEvents>> = { items: [] };
  try {
    events = await fetchPublicEvents(tenant.slug);
  } catch {
    events = { items: [] };
  }

  return (
    <div className="max-w-4xl mx-auto px-6 py-16">
      <h1 className="font-heading text-3xl font-semibold text-brand">Upcoming events</h1>
      <p className="mt-2 text-[var(--cc-text-muted)]">
        What&apos;s happening at {name} — everyone is welcome.
      </p>

      <div className="mt-8 space-y-4">
        {events.items.map((event) => (
          <Card key={event.id} className="p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h2 className="font-heading text-xl font-semibold text-brand">{event.title}</h2>
                <p className="text-sm text-[var(--cc-text-muted)] mt-1.5 flex items-center gap-1.5">
                  <CalendarDays size={14} /> {formatDate(event.startsAt)}
                </p>
                {event.location ? (
                  <p className="text-sm text-[var(--cc-text-muted)] flex items-center gap-1.5 mt-0.5">
                    <MapPin size={14} /> {event.location}
                  </p>
                ) : null}
                {event.description ? (
                  <p className="text-sm text-[var(--cc-text-muted)] mt-3 max-w-xl">{event.description}</p>
                ) : null}
              </div>
            </div>
          </Card>
        ))}
        {events.items.length === 0 ? (
          <EmptyState
            title="No upcoming events"
            description="New events will be announced here and on Sundays."
            action={
              <a href="/contact" className={buttonClasses('outline', 'md')}>
                Contact us
              </a>
            }
          />
        ) : null}
      </div>
    </div>
  );
}
