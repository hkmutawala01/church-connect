import { resolvePublicTenant, settingsOf } from '@/lib/tenant';

export const metadata = { title: 'Leadership' };

export default async function LeadershipPage() {
  const tenant = await resolvePublicTenant();
  const settings = settingsOf(tenant);
  const leaders = settings.leaders ?? [];

  return (
    <div className="max-w-5xl mx-auto px-6 py-16">
      <h1 className="font-heading text-3xl font-semibold text-brand">Leadership</h1>
      <p className="mt-3 max-w-2xl text-[var(--cc-text-muted)]">
        {settings.leadershipIntro ?? 'Our church is led by a team called to shepherd and serve.'}
      </p>

      {leaders.length === 0 ? (
        <p className="mt-8 text-[var(--cc-text-muted)]">Leadership profiles are coming soon.</p>
      ) : (
        <div className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {leaders.map((leader) => (
            <div
              key={`${leader.name}-${leader.role}`}
              className="rounded-[var(--cc-radius-lg)] border border-[var(--cc-border)] p-6"
            >
              <div
                className="w-14 h-14 rounded-full flex items-center justify-center font-heading font-bold text-lg"
                style={{ background: 'var(--tenant-accent)', color: 'var(--tenant-primary)' }}
              >
                {leader.name
                  .split(' ')
                  .map((p) => p.charAt(0))
                  .slice(0, 2)
                  .join('')}
              </div>
              <p className="mt-4 font-heading font-semibold">{leader.name}</p>
              <p className="text-sm text-[var(--tenant-accent)] font-medium">{leader.role}</p>
              {leader.bio ? <p className="mt-2 text-sm text-[var(--cc-text-muted)]">{leader.bio}</p> : null}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
