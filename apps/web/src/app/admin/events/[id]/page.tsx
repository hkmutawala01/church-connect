import { notFound, redirect } from 'next/navigation';
import { CalendarDays, MapPin } from 'lucide-react';
import { getServerSession } from '@/lib/session';
import { serverApi } from '@/lib/server-api';
import { Badge, Card, CardHeader, PageHeader, statusTone } from '@church-connect/ui';
import { AddMemberControl } from '@/components/add-member-control';
import { EntityActions } from '@/components/entity-actions';
import { RemoveMemberButton } from '@/components/remove-member-button';

interface EventDetail {
  id: string;
  title: string;
  description: string | null;
  category: string;
  startsAt: string;
  endsAt: string | null;
  location: string | null;
  status: string;
  isPublic: boolean;
  capacity: number | null;
  registrations: { id: string; memberId: string; firstName: string; lastName: string; status: string; registeredAt: string }[];
}

export default async function EventDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession();
  if (!session) redirect('/login?next=/admin/events');
  const { id } = await params;
  const api = await serverApi();

  let event: EventDetail | null = null;
  try {
    event = (await api.events.detail(id)) as unknown as EventDetail;
  } catch {
    event = null;
  }
  if (!event) notFound();

  return (
    <div>
      <PageHeader
        title={event.title}
        description={event.description ?? undefined}
        actions={<AddMemberControl target="event" targetId={event.id} label="Register" />}
      />
      <div className="mb-6">
        <EntityActions
          kind="event"
          id={event.id}
          name={event.title}
          description={event.description}
          extra={{ location: event.location, status: event.status }}
          backHref="/admin/events"
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="p-6">
          <Badge tone={statusTone(event.status)}>{event.status}</Badge>
          <ul className="mt-4 space-y-3 text-sm text-[var(--cc-text-muted)]">
            <li className="flex items-center gap-2">
              <CalendarDays size={15} />
              {new Date(event.startsAt).toLocaleString('en-KE', { dateStyle: 'full', timeStyle: 'short' })}
            </li>
            {event.endsAt ? (
              <li className="flex items-center gap-2">
                <CalendarDays size={15} /> Until {new Date(event.endsAt).toLocaleString('en-KE', { dateStyle: 'medium', timeStyle: 'short' })}
              </li>
            ) : null}
            <li className="flex items-center gap-2">
              <MapPin size={15} /> {event.location ?? 'Location TBA'}
            </li>
          </ul>
          <div className="mt-5 pt-4 border-t border-[var(--cc-border)] flex items-center justify-between">
            <span className="text-sm text-[var(--cc-text-muted)]">Registrations</span>
            <span className="text-2xl font-semibold tabular-nums text-brand">
              {event.registrations.filter((r) => r.status === 'registered').length}
              {event.capacity ? <span className="text-sm text-[var(--cc-text-subtle)]"> / {event.capacity}</span> : null}
            </span>
          </div>
          <p className="mt-2 text-xs text-[var(--cc-text-subtle)]">
            {event.isPublic ? 'Listed on the public website' : 'Internal event'}
          </p>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader title="Registrations" description="People signed up for this event" />
          <ul className="divide-y divide-[var(--cc-border)]">
            {event.registrations.map((registration) => (
              <li key={registration.id} className="flex items-center justify-between px-5 py-3 text-sm">
                <a href={`/admin/members/${registration.memberId}`} className="font-medium text-brand hover:underline">
                  {registration.firstName} {registration.lastName}
                </a>
                <div className="flex items-center gap-2">
                  <Badge tone={registration.status === 'registered' ? 'success' : 'neutral'}>{registration.status}</Badge>
                  {registration.status === 'registered' ? (
                    <RemoveMemberButton
                      target="event"
                      targetId={event.id}
                      memberId={registration.memberId}
                      name={`${registration.firstName} ${registration.lastName}`}
                    />
                  ) : null}
                </div>
              </li>
            ))}
            {event.registrations.length === 0 ? (
              <li className="px-5 py-8 text-center text-sm text-[var(--cc-text-muted)]">
                No registrations yet — use the search to register people.
              </li>
            ) : null}
          </ul>
        </Card>
      </div>
    </div>
  );
}
