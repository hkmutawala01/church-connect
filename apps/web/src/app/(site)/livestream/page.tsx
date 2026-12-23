import { resolvePublicTenant, settingsOf } from '@/lib/tenant';
import { buttonClasses } from '@church-connect/ui';

export const metadata = { title: 'Livestream' };

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export default async function LivestreamPage() {
  const tenant = await resolvePublicTenant();
  const settings = settingsOf(tenant);
  const info = tenant.info;
  const livestream = settings.livestream;
  const services = (info?.services ?? []).filter((s) => s.isActive !== false && s.serviceType === 'sunday');

  return (
    <div className="max-w-4xl mx-auto px-6 py-16">
      <h1 className="font-heading text-3xl font-semibold text-brand">Livestream</h1>
      <p className="mt-3 text-[var(--cc-text-muted)]">
        Join our services online wherever you are.
      </p>

      {livestream?.url ? (
        <div className="mt-8">
          <a
            href={livestream.url}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonClasses('primary', 'lg')}
            style={{ background: 'var(--tenant-accent)', color: 'var(--tenant-primary)' }}
          >
            Watch the livestream
          </a>
          {livestream.scheduleNote ? (
            <p className="mt-3 text-sm text-[var(--cc-text-muted)]">{livestream.scheduleNote}</p>
          ) : null}
        </div>
      ) : (
        <div className="mt-8 rounded-[var(--cc-radius-lg)] border border-dashed border-[var(--cc-border)] p-8 text-center">
          <p className="font-heading text-xl font-semibold">Livestream link coming soon</p>
          <p className="mt-2 text-sm text-[var(--cc-text-muted)]">
            We are preparing our online broadcast. In the meantime, we would love to see you in person —{' '}
            <a href="/plan-a-visit" className="underline" style={{ color: 'var(--tenant-accent)' }}>
              plan your visit
            </a>
            .
          </p>
        </div>
      )}

      {services.length > 0 ? (
        <div className="mt-10">
          <h2 className="font-heading text-xl font-semibold">Service times</h2>
          <ul className="mt-4 space-y-3">
            {services.map((s) => (
              <li key={s.id} className="flex items-center justify-between rounded-md border border-[var(--cc-border)] px-4 py-3 text-sm">
                <span>{s.name}</span>
                <span className="text-[var(--cc-text-muted)]">
                  {DAY_NAMES[s.dayOfWeek ?? 0]} · {s.startTime}
                  {s.endTime ? `–${s.endTime}` : ''}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
