import Link from 'next/link';
import { redirect } from 'next/navigation';
import { CalendarDays, Globe, MapPin, Users } from 'lucide-react';
import { getServerSession } from '@/lib/session';
import { serverApi } from '@/lib/server-api';
import { Badge, Card, PageHeader, StatCard, statusTone } from '@church-connect/ui';

export const metadata = { title: 'Events' };

function formatDate(iso: string) {
  return new Date(iso).toLocaleString('en-KE', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default async function EventsPage() {
  const session = await getServerSession();
  if (!session) redirect('/login?next=/admin/events');
  const api = await serverApi();

  const events = await api.events.list('upcoming').catch(() => ({ items: [] }));
  const totalRegistered = events.items.reduce((sum, e) => sum + e.registrationCount, 0);
  const publicCount = events.items.filter((e) => e.isPublic).length;

  return (
    <div>
      <PageHeader title="Events" description="Upcoming church activities and registrations." />
      <div className="grid gap-4 sm:grid-cols-3 mb-6">
        <StatCard label="Upcoming events" value={events.items.length} icon={<CalendarDays size={20} />} tone="info" />
        <StatCard label="Total registered" value={totalRegistered} icon={<Users size={20} />} tone="success" />
        <StatCard label="Public events" value={publicCount} icon={<Globe size={20} />} tone="purple" />
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {events.items.map((event) => (
          <Link key={event.id} href={`/admin/events/${event.id}`}>
            <Card className="p-5 hover:border-brand transition cursor-pointer h-full">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <Badge tone="neutral">{event.category}</Badge>
                  <h3 className="font-heading text-lg font-semibold mt-2">{event.title}</h3>
                  <p className="text-sm text-[var(--cc-text-muted)] mt-1 flex items-center gap-1.5">
                    <CalendarDays size={14} /> {formatDate(event.startsAt)}
                  </p>
                  <p className="text-sm text-[var(--cc-text-muted)] flex items-center gap-1.5 mt-0.5">
                    <MapPin size={14} /> {event.location ?? 'Location TBA'}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <Badge tone={statusTone(event.status)}>{event.status}</Badge>
                  <p className="text-2xl font-semibold tabular-nums text-brand mt-2">{event.registrationCount}</p>
                  <p className="text-[10px] uppercase tracking-wide text-[var(--cc-text-subtle)]">
                    registered{event.capacity ? ` / ${event.capacity}` : ''}
                  </p>
                </div>
              </div>
            </Card>
          </Link>
        ))}
        {events.items.length === 0 ? (
          <Card className="p-10 text-center text-sm text-[var(--cc-text-muted)] md:col-span-2">
            No upcoming events.
          </Card>
        ) : null}
      </div>
    </div>
  );
}
