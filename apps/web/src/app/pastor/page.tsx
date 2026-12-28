import { redirect } from 'next/navigation';
import { CalendarDays, Check, Church, HeartHandshake, MessageSquare, TrendingUp, Users } from 'lucide-react';
import { getServerSession } from '@/lib/session';
import { serverApi } from '@/lib/server-api';
import { Avatar, Badge, Card, CardHeader, StatCard } from '@church-connect/ui';
import { BarList, Delta, HealthRing } from '@/components/charts';

export const metadata = { title: 'Leadership overview' };

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export default async function PastorOverview() {
  const session = await getServerSession();
  if (!session) redirect('/login?next=/pastor');
  const api = await serverApi();

  const [dashboard, cases, prayers, welfare] = await Promise.all([
    api.dashboard.summary().catch(() => null),
    api.pastoral.cases().catch(() => ({ items: [] })),
    api.prayer.list({ status: 'open' }).catch(() => ({ items: [] })),
    api.welfare.list('open').catch(() => ({ items: [] })),
  ]);

  if (!dashboard) {
    return (
      <Card className="p-10 text-center text-[var(--cc-text-muted)]">
        The overview is unavailable right now. Please refresh in a moment.
      </Card>
    );
  }

  const openCases = cases.items.filter((c) => c.status !== 'closed');
  const firstName = session.user.name.split(' ')[0];
  const health = dashboard.churchHealth;

  // Pastoral priorities: overdue visitor follow-ups first, then the most
  // recent open care cases, then open welfare needs.
  const priorities: { title: string; note: string; tone: 'danger' | 'warning' | 'neutral' }[] = [];
  if (dashboard.followups.visitorsOverdue > 0) {
    priorities.push({
      title: `Follow up with ${dashboard.followups.visitorsOverdue} overdue visitor${dashboard.followups.visitorsOverdue === 1 ? '' : 's'}`,
      note: 'Follow-up window has passed',
      tone: 'danger',
    });
  }
  if (dashboard.followups.visitorsPending > dashboard.followups.visitorsOverdue) {
    const pending = dashboard.followups.visitorsPending - dashboard.followups.visitorsOverdue;
    priorities.push({ title: `Contact ${pending} new visitor${pending === 1 ? '' : 's'}`, note: 'Within the follow-up window', tone: 'warning' });
  }
  for (const c of openCases.slice(0, 2)) {
    priorities.push({ title: c.title, note: `${c.memberFirstName} ${c.memberLastName} · ${c.status.replace('_', ' ')}`, tone: 'neutral' });
  }
  if (welfare.items.length > 0) {
    priorities.push({ title: `${welfare.items.length} welfare case${welfare.items.length === 1 ? '' : 's'} awaiting assessment`, note: 'Care and benevolence', tone: 'neutral' });
  }

  return (
    <div>
      {/* Greeting banner */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4 rounded-[var(--cc-radius-lg)] bg-brand px-6 py-5 text-white shadow-[var(--cc-shadow)]">
        <div className="flex items-center gap-4">
          <Avatar name={session.user.name} size={44} />
          <div>
            <h1 className="font-heading text-2xl font-semibold">Shalom, {firstName}!</h1>
            <p className="text-sm text-white/75">
              Leading God&rsquo;s people with wisdom and care — {session.membership?.tenant.name ?? 'your church'}.
            </p>
          </div>
        </div>
        <div className="text-right">
          <p className="text-sm font-medium">{session.user.name}</p>
          <p className="text-xs text-white/70">
            {session.membership?.role?.name ?? 'Pastoral team'}
          </p>
        </div>
      </div>

      {/* KPI row */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Congregation"
          value={dashboard.members.total}
          icon={<Users size={20} />}
          tone="brand"
          hint={dashboard.members.newMembersDeltaPct == null ? undefined : <Delta pct={dashboard.members.newMembersDeltaPct} />}
        />
        <StatCard
          label="Attendance Rate"
          value={dashboard.attendance.ratePct == null ? '—' : `${dashboard.attendance.ratePct}%`}
          icon={<TrendingUp size={20} />}
          tone="info"
          hint={<span className="text-xs text-[var(--cc-text-subtle)]">avg last 4 services</span>}
        />
        <StatCard
          label="Care Cases"
          value={openCases.length}
          icon={<HeartHandshake size={20} />}
          tone="purple"
          hint={<span className="text-xs text-[var(--cc-text-subtle)]">confidential — pastoral team</span>}
        />
        <StatCard
          label="Prayer Requests"
          value={prayers.items.length}
          icon={<MessageSquare size={20} />}
          tone="warning"
          hint={<span className="text-xs text-[var(--cc-text-subtle)]">open</span>}
        />
      </div>

      {/* Health + engagement + priorities */}
      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card>
          <CardHeader title="Church Health" description="Attendance · engagement · follow-ups" />
          <div className="p-5">
            <HealthRing score={health.score} label={health.score >= 70 ? 'Healthy' : health.score >= 45 ? 'Steady' : 'Needs attention'} />
            <ul className="mt-5 space-y-2.5">
              {health.components.map((component) => (
                <li key={component.label} className="flex items-center justify-between text-sm">
                  <span className="inline-flex items-center gap-2 text-[var(--cc-text-muted)]">
                    <span
                      className={`flex h-5 w-5 items-center justify-center rounded-full ${
                        component.ok ? 'bg-[var(--cc-success-bg)] text-[var(--cc-success)]' : 'bg-[var(--cc-warning-bg)] text-[var(--cc-warning)]'
                      }`}
                    >
                      <Check size={12} />
                    </span>
                    {component.label}
                  </span>
                  <Badge tone={component.ok ? 'success' : 'warning'}>{component.ok ? 'on track' : 'review'}</Badge>
                </li>
              ))}
            </ul>
          </div>
        </Card>

        <Card>
          <CardHeader title="Ministry Engagement" description="Active members per ministry" />
          <div className="p-5">
            {dashboard.ministryEngagement.length > 0 ? (
              <BarList
                items={dashboard.ministryEngagement.map((m) => ({
                  label: m.name,
                  value: m.pct,
                  hint: `${m.members} members · ${m.pct}%`,
                }))}
              />
            ) : (
              <p className="py-10 text-center text-sm text-[var(--cc-text-muted)]">No ministries configured yet.</p>
            )}
          </div>
        </Card>

        <Card>
          <CardHeader
            title="Pastoral Priorities"
            description="What needs your attention"
            action={<a href="/pastor/care" className="text-sm font-medium text-brand">View all →</a>}
          />
          <ol className="divide-y divide-[var(--cc-border)]">
            {priorities.length > 0 ? (
              priorities.slice(0, 5).map((priority, i) => (
                <li key={i} className="flex items-start gap-3 px-5 py-3.5">
                  <span className="flex h-6 w-6 flex-none items-center justify-center rounded-full bg-brand/10 text-xs font-bold text-brand">
                    {i + 1}
                  </span>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-[var(--cc-text)]">{priority.title}</p>
                    <p className="text-xs text-[var(--cc-text-muted)]">{priority.note}</p>
                  </div>
                  {priority.tone === 'danger' ? <Badge tone="danger">High</Badge> : null}
                  {priority.tone === 'warning' ? <Badge tone="warning">Medium</Badge> : null}
                  {priority.tone === 'neutral' ? <Badge tone="neutral">Normal</Badge> : null}
                </li>
              ))
            ) : (
              <li className="px-5 py-10 text-center text-sm text-[var(--cc-text-muted)]">
                Nothing outstanding — the flock is at peace.
              </li>
            )}
          </ol>
        </Card>
      </div>

      {/* Upcoming services + care docket */}
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Upcoming Services" description="This week's gatherings" />
          <ul className="divide-y divide-[var(--cc-border)]">
            {dashboard.services.upcoming.slice(0, 4).map((service) => (
              <li key={service.id} className="flex items-center gap-4 px-5 py-4">
                <span className="flex h-10 w-10 flex-none items-center justify-center rounded-full bg-brand/10 text-brand">
                  <Church size={16} />
                </span>
                <div className="flex-1">
                  <p className="text-sm font-medium">{service.name}</p>
                  <p className="text-xs text-[var(--cc-text-muted)] flex items-center gap-1.5 mt-0.5">
                    <CalendarDays size={12} />
                    {service.nextDate ? (
                      <>
                        {DAY_NAMES[service.dayOfWeek]},{' '}
                        {`${MONTHS[Number(service.nextDate.slice(5, 7)) - 1]} ${Number(service.nextDate.slice(8, 10))}`} ·{' '}
                      </>
                    ) : null}
                    {service.startTime.slice(0, 5)}
                    {service.branchName ? ` · ${service.branchName}` : ''}
                  </p>
                </div>
                <a href="/pastor/care" className="text-xs font-medium text-brand whitespace-nowrap">
                  Service plan →
                </a>
              </li>
            ))}
          </ul>
        </Card>

        <Card>
          <CardHeader title="Your care docket" description="Open cases (encrypted notes stay confidential)" />
          <ul className="divide-y divide-[var(--cc-border)]">
            {cases.items.slice(0, 6).map((c) => (
              <li key={c.id} className="flex items-center justify-between px-5 py-3 text-sm">
                <div className="min-w-0">
                  <a href={`/pastor/care/${c.id}`} className="font-medium text-brand hover:underline">
                    {c.title}
                  </a>
                  <p className="text-xs text-[var(--cc-text-muted)]">
                    {c.memberFirstName} {c.memberLastName} · {c.noteCount} note{c.noteCount === 1 ? '' : 's'}
                  </p>
                </div>
                <Badge tone={c.status === 'closed' ? 'neutral' : c.status === 'in_progress' ? 'warning' : 'success'}>
                  {c.status.replace('_', ' ')}
                </Badge>
              </li>
            ))}
            {cases.items.length === 0 ? (
              <li className="px-5 py-10 text-center text-sm text-[var(--cc-text-muted)]">No cases — the flock is at peace.</li>
            ) : null}
          </ul>
        </Card>
      </div>

      {/* Prayer needs */}
      <Card className="mt-6">
        <CardHeader title="Prayer needs" description="Open requests (anonymous honoured)" />
        <ul className="grid gap-x-8 divide-y divide-[var(--cc-border)] sm:grid-cols-2 sm:divide-y-0">
          {prayers.items.slice(0, 6).map((p) => (
            <li key={p.id} className="flex items-start justify-between gap-4 px-5 py-3.5 sm:border-b sm:border-[var(--cc-border)]">
              <div>
                <p className="text-sm font-medium">{p.title}</p>
                <p className="text-xs text-[var(--cc-text-muted)] mt-0.5">
                  {p.isAnonymous ? 'Anonymous' : `${p.submitterFirstName ?? ''} ${p.submitterLastName ?? ''}`} ·{' '}
                  {p.prayedForCount} prayed
                </p>
              </div>
              <Badge tone="warning">open</Badge>
            </li>
          ))}
          {prayers.items.length === 0 ? (
            <li className="px-5 py-10 text-center text-sm text-[var(--cc-text-muted)] sm:col-span-2">No open requests.</li>
          ) : null}
        </ul>
      </Card>
    </div>
  );
}
