import { Calendar, Clock, Crown, HeartHandshake, MapPin, Megaphone, Sparkles, Play } from 'lucide-react';
import { createApiClient } from '@church-connect/api-client';
import { resolvePublicTenant, settingsOf } from '@/lib/tenant';
import { buttonClasses } from '@church-connect/ui';
import { API_INTERNAL_URL } from '@/lib/api';

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatSermonDate(iso: string): string {
  const d = new Date(iso);
  return `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
}

export default async function HomePage() {
  const tenant = await resolvePublicTenant();
  const settings = settingsOf(tenant);
  const info = tenant.info;
  const name = info?.tenant.name ?? 'Church Connect';

  if (!info) {
    return (
      <div className="max-w-3xl mx-auto px-6 py-24 text-center">
        <h1 className="font-heading text-3xl font-semibold">Church Connect</h1>
        <p className="mt-3 text-[var(--cc-text-muted)]">
          The church site is starting up. Please refresh in a moment.
        </p>
      </div>
    );
  }

  // Latest sermon + upcoming events for the home cards (public endpoints).
  const publicClient = createApiClient({
    baseUrl: API_INTERNAL_URL,
    fetchImpl: (input, init) => fetch(input, { ...init, cache: 'no-store' }),
  });
  const [sermons, events] = await Promise.all([
    publicClient.public.tenantSermons(tenant.slug).catch(() => ({ items: [] })),
    publicClient.public.tenantEvents(tenant.slug).catch(() => ({ items: [] })),
  ]);
  const latestSermon = sermons.items[0] ?? null;
  const nextEvents = events.items.slice(0, 3);

  const services = info.services.filter((s) => s.isActive !== false);
  const mainBranch = info.branches.find((b) => b.isMain) ?? info.branches[0];

  const cards = [
    { icon: Crown, title: 'Our Vision', text: settings.vision ?? 'To see lives transformed by the Gospel.', href: '/about', cta: 'Learn more' },
    { icon: Sparkles, title: 'Our Ministries', text: 'Find your place to serve and belong.', href: '/ministries', cta: 'Explore' },
    { icon: Calendar, title: 'Upcoming Events', text: 'Grow, connect and serve together.', href: '/events', cta: 'See events' },
    { icon: HeartHandshake, title: 'Online Giving', text: 'Partner with us in what God is doing.', href: '/give', cta: 'Give now' },
  ];

  return (
    <div>
      {/* Hero */}
      <section className="bg-brand text-white">
        <div className="max-w-6xl mx-auto px-6 py-24 grid gap-10 md:grid-cols-[1.2fr_1fr] items-center">
          <div>
            <p className="text-accent font-medium tracking-wide uppercase text-xs mb-4">
              {info.tenant.country ?? 'Welcome'} · Welcome home
            </p>
            <h1 className="font-heading text-4xl md:text-5xl font-semibold leading-tight">
              Welcome to {name}
            </h1>
            <p className="mt-5 text-white/80 text-lg max-w-xl">
              {settings.tagline ?? 'A Christ-centred church, impacting lives and transforming communities.'}
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <a
                href="/plan-a-visit"
                className={buttonClasses('primary', 'lg')}
                style={{ background: 'var(--tenant-accent)', color: 'var(--tenant-primary)' }}
              >
                Join Us This Sunday →
              </a>
              <a
                href="/livestream"
                className={buttonClasses('outline', 'lg')}
                style={{ background: 'transparent', color: '#ffffff', borderColor: 'rgba(255,255,255,0.45)' }}
              >
                <Play size={16} /> Watch Live
              </a>
            </div>
          </div>

          {/* Service times card */}
          <div className="bg-white/10 rounded-[var(--cc-radius-lg)] p-6 backdrop-blur border border-white/15">
            <h2 className="font-heading text-xl font-semibold flex items-center gap-2">
              <Clock size={18} className="text-accent" /> Service times
            </h2>
            <ul className="mt-4 space-y-4">
              {services.slice(0, 4).map((service) => (
                <li key={service.id} className="flex items-start justify-between gap-4 text-sm">
                  <div>
                    <p className="font-semibold">{service.name}</p>
                    <p className="text-white/70">
                      {DAY_NAMES[service.dayOfWeek]}s · {service.startTime.slice(0, 5)}
                      {service.endTime ? `–${service.endTime.slice(0, 5)}` : ''}
                    </p>
                  </div>
                  <span className="text-accent text-xs font-medium whitespace-nowrap pt-1">
                    {info.branches.find((b) => b.id === service.branchId)?.name ?? ''}
                  </span>
                </li>
              ))}
            </ul>
            {mainBranch ? (
              <p className="mt-5 pt-4 border-t border-white/15 text-xs text-white/70 flex items-center gap-1.5">
                <MapPin size={13} /> {mainBranch.location ?? mainBranch.name}
              </p>
            ) : null}
          </div>
        </div>
      </section>

      {/* Vision / Ministries / Events / Giving cards */}
      <section className="max-w-6xl mx-auto px-6 py-16 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map((card) => (
          <a
            key={card.title}
            href={card.href}
            className="group bg-[var(--cc-surface)] border border-[var(--cc-border)] rounded-[var(--cc-radius-lg)] p-7 transition hover:shadow-[var(--cc-shadow)] hover:border-brand/30"
          >
            <div className="w-11 h-11 rounded-full bg-brand/10 text-brand flex items-center justify-center">
              <card.icon size={20} />
            </div>
            <h3 className="mt-4 font-heading text-lg font-semibold text-brand">{card.title}</h3>
            <p className="mt-2 text-sm text-[var(--cc-text-muted)] leading-relaxed">{card.text}</p>
            <span className="mt-4 inline-block text-sm font-medium text-brand group-hover:underline">
              {card.cta} →
            </span>
          </a>
        ))}
      </section>

      {/* Latest sermon + next events */}
      <section className="bg-[var(--cc-surface)] border-y border-[var(--cc-border)]">
        <div className="max-w-6xl mx-auto px-6 py-16 grid gap-8 lg:grid-cols-2">
          {latestSermon ? (
            <div>
              <h2 className="font-heading text-2xl font-semibold">Latest Sermon</h2>
              <a
                href="/sermons"
                className="mt-6 flex items-start gap-5 rounded-[var(--cc-radius-lg)] border border-[var(--cc-border)] p-6 transition hover:shadow-[var(--cc-shadow)]"
              >
                <span className="flex h-14 w-14 flex-none items-center justify-center rounded-full bg-brand text-white">
                  <Play size={22} />
                </span>
                <div>
                  <h3 className="font-heading text-xl font-semibold text-brand">{latestSermon.title}</h3>
                  <p className="mt-1.5 text-sm text-[var(--cc-text-muted)]">
                    {latestSermon.speakerName ?? 'Guest speaker'} · {formatSermonDate(latestSermon.preachedAt)}
                    {latestSermon.scriptureRef ? ` · ${latestSermon.scriptureRef}` : ''}
                  </p>
                  <span className="mt-3 inline-block text-sm font-medium text-brand">Watch now →</span>
                </div>
              </a>
            </div>
          ) : (
            <div>
              <h2 className="font-heading text-2xl font-semibold">Latest Sermon</h2>
              <p className="mt-6 rounded-[var(--cc-radius-lg)] border border-dashed border-[var(--cc-border)] p-6 text-sm text-[var(--cc-text-muted)]">
                Sermons will appear here once published.
              </p>
            </div>
          )}

          <div>
            <h2 className="font-heading text-2xl font-semibold">Upcoming Events</h2>
            {nextEvents.length > 0 ? (
              <ul className="mt-6 space-y-3">
                {nextEvents.map((event) => {
                  const d = new Date(event.startsAt);
                  return (
                    <li key={event.id}>
                      <a
                        href="/events"
                        className="flex items-center gap-4 rounded-[var(--cc-radius)] border border-[var(--cc-border)] p-4 transition hover:border-brand/30"
                      >
                        <div className="flex h-12 w-12 flex-none flex-col items-center justify-center rounded-[var(--cc-radius)] bg-brand/10 text-brand">
                          <span className="text-[10px] font-bold uppercase leading-none">{MONTHS[d.getMonth()]}</span>
                          <span className="text-base font-bold leading-tight">{d.getDate()}</span>
                        </div>
                        <div>
                          <p className="font-semibold text-[var(--cc-text)]">{event.title}</p>
                          <p className="text-xs text-[var(--cc-text-muted)]">
                            {DAY_NAMES[d.getDay()]} · {d.toLocaleTimeString('en-KE', { hour: '2-digit', minute: '2-digit' })}
                            {event.location ? ` · ${event.location}` : ''}
                          </p>
                        </div>
                      </a>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="mt-6 rounded-[var(--cc-radius-lg)] border border-dashed border-[var(--cc-border)] p-6 text-sm text-[var(--cc-text-muted)]">
                No upcoming events right now — check back soon.
              </p>
            )}
          </div>
        </div>
      </section>

      {/* What to expect */}
      <section className="max-w-6xl mx-auto px-6 py-16">
        <h2 className="font-heading text-2xl font-semibold text-center">What to expect</h2>
        <div className="mt-10 grid gap-8 md:grid-cols-3 text-center">
          {[
            { icon: Megaphone, title: 'Warm welcome', text: 'Our team will greet you and help you find a seat. Come as you are.' },
            { icon: Clock, title: 'Worship & the Word', text: 'Expect heartfelt worship and practical, Bible-based teaching.' },
            { icon: MapPin, title: 'Family environment', text: 'Children are cared for in a safe, joyful ministry environment.' },
          ].map((item) => (
            <div key={item.title} className="px-4">
              <div className="w-12 h-12 mx-auto rounded-full bg-brand/10 text-brand flex items-center justify-center">
                <item.icon size={22} />
              </div>
              <h3 className="mt-4 font-semibold text-[var(--cc-text)]">{item.title}</h3>
              <p className="mt-2 text-sm text-[var(--cc-text-muted)]">{item.text}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Verse band */}
      <section className="bg-brand text-white">
        <div className="max-w-3xl mx-auto px-6 py-16 text-center">
          <p className="font-heading text-xl md:text-2xl leading-relaxed italic">
            &ldquo;For I know the plans I have for you, declares the Lord, plans to give you hope and a future.&rdquo;
          </p>
          <p className="mt-4 text-accent text-sm font-semibold tracking-wide uppercase">— Jeremiah 29:11</p>
        </div>
      </section>
    </div>
  );
}
