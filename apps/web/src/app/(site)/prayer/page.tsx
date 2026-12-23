import { resolvePublicTenant } from '@/lib/tenant';
import { PrayerRequestForm } from '@/components/public-forms';

export const metadata = { title: 'Prayer' };

export default async function PrayerPage() {
  const tenant = await resolvePublicTenant();

  return (
    <div className="max-w-4xl mx-auto px-6 py-16">
      <h1 className="font-heading text-3xl font-semibold text-brand">Prayer requests</h1>
      <p className="mt-3 max-w-2xl text-[var(--cc-text-muted)]">
        Whatever you are walking through, you do not have to carry it alone. Requests submitted here go
        directly and confidentially to the pastoral team, who pray over every one.
      </p>

      <div className="mt-10">
        {tenant.info ? (
          <PrayerRequestForm slug={tenant.slug} />
        ) : (
          <p className="text-sm text-[var(--cc-text-muted)]">Prayer submission is unavailable right now.</p>
        )}
      </div>

      <p className="mt-6 text-sm text-[var(--cc-text-muted)]">
        In urgent situations, please also reach out to the church office directly — a pastor is always
        available for members of our church family.
      </p>
    </div>
  );
}
