import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { resolvePublicTenant, settingsOf } from '@/lib/tenant';
import { brandStyle } from '@church-connect/design-system';

export default async function SiteLayout({ children }: { children: React.ReactNode }) {
  const tenant = await resolvePublicTenant();
  const settings = settingsOf(tenant);
  if (settings.publicSiteEnabled === false) {
    if (settings.externalWebsiteUrl) {
      redirect(settings.externalWebsiteUrl);
    }
    notFound();
  }
  const name = tenant.info?.tenant.name ?? 'Church Connect';
  const portalHref = settings.portalUrl ?? '/login';

  return (
    <div style={brandStyle(tenant.info?.branding) as React.CSSProperties} className="min-h-screen flex flex-col">
      <header className="bg-brand text-white">
        <div className="max-w-6xl mx-auto px-6 py-4 flex items-center justify-between gap-6">
          <Link href="/" className="flex items-center gap-3">
            <span className="w-9 h-9 rounded-full bg-accent text-brand flex items-center justify-center font-heading font-bold">
              {name.charAt(0)}
            </span>
            <span className="font-heading text-lg font-semibold tracking-wide">{name}</span>
          </Link>
          <nav className="hidden md:flex items-center gap-6 text-sm">
            <Link href="/about" className="opacity-80 hover:opacity-100 transition">About</Link>
            <Link href="/plan-a-visit" className="opacity-80 hover:opacity-100 transition">Plan a visit</Link>
            <Link href="/sermons" className="opacity-80 hover:opacity-100 transition">Sermons</Link>
            <Link href="/events" className="opacity-80 hover:opacity-100 transition">Events</Link>
            <Link href="/ministries" className="opacity-80 hover:opacity-100 transition">Ministries</Link>
            <Link href="/give" className="opacity-80 hover:opacity-100 transition">Give</Link>
            <Link href="/prayer" className="opacity-80 hover:opacity-100 transition">Prayer</Link>
            <Link href="/contact" className="opacity-80 hover:opacity-100 transition">Contact</Link>
          </nav>
          {!settings.hidePortalLink && (
            <Link
              href={portalHref}
              className="text-sm bg-accent text-brand font-semibold px-4 py-2 rounded-[var(--cc-radius)] hover:opacity-90 transition"
            >
              Sign in
            </Link>
          )}
        </div>
      </header>

      <main className="flex-1">{children}</main>

      <footer className="bg-brand-2 text-white/80">
        <div className="max-w-6xl mx-auto px-6 py-10 grid gap-8 md:grid-cols-3 text-sm">
          <div>
            <p className="font-heading text-white text-lg">{name}</p>
            <p className="mt-2">{settings.tagline ?? 'A family growing together in faith.'}</p>
          </div>
          <div>
            <p className="font-semibold text-white mb-2">Contact</p>
            <p>{settings.address ?? '—'}</p>
            <p>{settings.contactPhone ?? ''}</p>
            <p>{settings.contactEmail ?? ''}</p>
          </div>
          <div>
            <p className="font-semibold text-white mb-2">Explore</p>
            <ul className="space-y-1">
              <li><Link href="/leadership" className="hover:text-white transition">Leadership</Link></li>
              <li><Link href="/branches" className="hover:text-white transition">Our branches</Link></li>
              <li><Link href="/livestream" className="hover:text-white transition">Livestream</Link></li>
              <li><Link href="/privacy" className="hover:text-white transition">Privacy policy</Link></li>
            </ul>
          </div>
          <div>
            <p className="font-semibold text-white mb-2">Platform</p>
            <p>
              Powered by <span className="text-accent font-semibold">Church Connect</span> — the
              open-source church platform.
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}
