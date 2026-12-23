import { resolvePublicTenant, settingsOf } from '@/lib/tenant';

export const metadata = { title: 'About' };

export default async function AboutPage() {
  const tenant = await resolvePublicTenant();
  const settings = settingsOf(tenant);
  const info = tenant.info;

  return (
    <div className="max-w-3xl mx-auto px-6 py-16">
      <h1 className="font-heading text-3xl font-semibold text-brand">About {info?.tenant.name}</h1>
      <div className="mt-6 space-y-5 text-[var(--cc-text-muted)] leading-relaxed">
        <p>{settings.about ?? 'We are a community of people following Jesus together.'}</p>
        {settings.vision ? (
          <div>
            <h2 className="font-heading text-xl font-semibold text-[var(--cc-text)]">Our vision</h2>
            <p className="mt-2">{settings.vision}</p>
          </div>
        ) : null}
        {settings.mission ? (
          <div>
            <h2 className="font-heading text-xl font-semibold text-[var(--cc-text)]">Our mission</h2>
            <p className="mt-2">{settings.mission}</p>
          </div>
        ) : null}
        {settings.leadershipIntro ? (
          <div>
            <h2 className="font-heading text-xl font-semibold text-[var(--cc-text)]">Leadership</h2>
            <p className="mt-2">{settings.leadershipIntro}</p>
          </div>
        ) : null}
      </div>
    </div>
  );
}
