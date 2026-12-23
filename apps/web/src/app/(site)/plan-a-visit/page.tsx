import { resolvePublicTenant, settingsOf } from '@/lib/tenant';
import { VisitorRegistrationForm } from '@/components/public-forms';

export const metadata = { title: 'Plan your visit' };

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export default async function PlanAVisitPage() {
  const tenant = await resolvePublicTenant();
  const settings = settingsOf(tenant);
  const info = tenant.info;
  const services = (info?.services ?? []).filter((s) => s.isActive !== false);
  const mainBranch = info?.branches.find((b) => b.isMain) ?? info?.branches[0];

  return (
    <div className="max-w-5xl mx-auto px-6 py-16">
      <h1 className="font-heading text-3xl font-semibold text-brand">Plan your visit</h1>
      <p className="mt-3 max-w-2xl text-[var(--cc-text-muted)]">
        We would love to meet you. Register ahead and our welcome team will be ready for you at the door.
      </p>

      <div className="mt-10 grid gap-8 lg:grid-cols-[1fr_1.1fr]">
        <div>
          <h2 className="font-heading text-xl font-semibold">Service times</h2>
          <ul className="mt-4 space-y-3">
            {services.map((s) => (
              <li key={s.id} className="rounded-md border border-[var(--cc-border)] px-4 py-3 text-sm">
                <p className="font-medium">{s.name}</p>
                <p className="text-[var(--cc-text-muted)]">
                  {DAY_NAMES[s.dayOfWeek ?? 0]} · {s.startTime}
                  {s.endTime ? `–${s.endTime}` : ''}
                </p>
              </li>
            ))}
          </ul>

          {mainBranch ? (
            <div className="mt-6">
              <h2 className="font-heading text-xl font-semibold">Where to find us</h2>
              <p className="mt-2 text-sm text-[var(--cc-text-muted)]">
                {mainBranch.name}
                {mainBranch.location ? ` — ${mainBranch.location}` : ''}
              </p>
              <p className="mt-1 text-sm text-[var(--cc-text-muted)]">{settings.address ?? ''}</p>
            </div>
          ) : null}

          <div className="mt-6 rounded-[var(--cc-radius-lg)] bg-[var(--cc-muted)] p-5 text-sm text-[var(--cc-text-muted)]">
            <p className="font-semibold text-[var(--cc-text)]">What to expect</p>
            <p className="mt-2">
              A warm welcome, heartfelt worship, and a practical message from the Scriptures. Come as you
              are — there is no dress code, and our team will help you find a seat.
            </p>
          </div>
        </div>

        <div>
          <h2 className="font-heading text-xl font-semibold">Register ahead (optional)</h2>
          <p className="mt-1 mb-4 text-sm text-[var(--cc-text-muted)]">
            Leave your details and we will follow up with directions and service details.
          </p>
          {tenant.info ? (
            <VisitorRegistrationForm slug={tenant.slug} />
          ) : (
            <p className="text-sm text-[var(--cc-text-muted)]">Registration is unavailable right now.</p>
          )}
        </div>
      </div>
    </div>
  );
}
