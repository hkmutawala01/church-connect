import { Calendar, Clock, MapPin } from 'lucide-react';
import { resolvePublicTenant, settingsOf } from '@/lib/tenant';
import { buttonClasses } from '@church-connect/ui';

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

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

  const services = info.services.filter((s) => s.isActive !== false);
  const mainBranch = info.branches.find((b) => b.isMain) ?? info.branches[0];

  return (
    <div>
      {/* Hero */}
      <section className="bg-brand text-white">
        <div className="max-w-6xl mx-auto px-6 py-24 grid gap-10 md:grid-cols-[1.2fr_1fr] items-center">
          <div>
            <p className="text-accent font-medium tracking-wide uppercase text-xs mb-4">
              {info.tenant.country ?? 'Welcome'} · {settings.tagline ? '' : 'Welcome home'}
            </p>
            <h1 className="font-heading text-4xl md:text-5xl font-semibold leading-tight">
              {settings.tagline ?? 'A family growing together in faith.'}
            </h1>
            <p className="mt-5 text-white/80 text-lg max-w-xl">
              {settings.about?.split('.')[0]}.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <a href="#services" className={buttonClasses('primary', 'lg')} style={{ background: 'var(--tenant-accent)', color: 'var(--tenant-primary)' }}>
                Plan your visit
              </a>
              <a href="/login" className={`${buttonClasses('outline', 'lg')} border-white/40 text-white hover:bg-white/10`}>
                Member sign in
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

      {/* Vision / Mission */}
      <section className="max-w-6xl mx-auto px-6 py-16 grid gap-8 md:grid-cols-2">
        <div className="bg-[var(--cc-surface)] border border-[var(--cc-border)] rounded-[var(--cc-radius-lg)] p-8">
          <h2 className="font-heading text-2xl font-semibold text-brand">Our vision</h2>
          <p className="mt-3 text-[var(--cc-text-muted)] leading-relaxed">
            {settings.vision ?? 'To see lives and communities transformed.'}
          </p>
        </div>
        <div className="bg-[var(--cc-surface)] border border-[var(--cc-border)] rounded-[var(--cc-radius-lg)] p-8">
          <h2 className="font-heading text-2xl font-semibold text-brand">Our mission</h2>
          <p className="mt-3 text-[var(--cc-text-muted)] leading-relaxed">
            {settings.mission ?? 'Making disciples who love God and serve people.'}
          </p>
        </div>
      </section>

      {/* What to expect */}
      <section className="bg-[var(--cc-surface)] border-y border-[var(--cc-border)]">
        <div className="max-w-6xl mx-auto px-6 py-16">
          <h2 className="font-heading text-2xl font-semibold text-center">What to expect</h2>
          <div className="mt-10 grid gap-8 md:grid-cols-3 text-center">
            {[
              { icon: Calendar, title: 'Warm welcome', text: 'Our team will greet you and help you find a seat. Come as you are.' },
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
        </div>
      </section>

      {/* CTA */}
      <section className="max-w-6xl mx-auto px-6 py-16 text-center">
        <h2 className="font-heading text-3xl font-semibold text-brand">
          We would love to meet you
        </h2>
        <p className="mt-3 text-[var(--cc-text-muted)] max-w-xl mx-auto">
          Join us this {DAY_NAMES[services[0]?.dayOfWeek ?? 0]} at{' '}
          {services[0] ? `${services[0].startTime.slice(0, 5)}` : '10:00'} — {mainBranch?.location ?? 'see branches'}.
        </p>
        <div id="services" className="mt-6 flex justify-center gap-3">
          <a href="/contact" className={buttonClasses('primary', 'lg')}>
            Contact us
          </a>
        </div>
      </section>
    </div>
  );
}
