import { NextResponse, type NextRequest } from 'next/server';

const SITE_PREFIXES = [
  '/about',
  '/account-deletion',
  '/branches',
  '/contact',
  '/events',
  '/give',
  '/leadership',
  '/livestream',
  '/ministries',
  '/plan-a-visit',
  '/prayer',
  '/privacy',
  '/sermons',
];

const NOINDEX_PREFIXES = [
  '/admin',
  '/pastor',
  '/platform',
  '/account',
  '/login',
  '/register',
  '/accept-invite',
  '/forgot-password',
  '/reset-password',
  '/verify-email',
];

const PLATFORM_ALLOWED_PREFIXES = [
  '/platform',
  '/login',
  '/account/security',
  '/forgot-password',
  '/reset-password',
  '/verify-email',
];

function matchesPrefix(pathname: string, prefixes: string[]): boolean {
  return prefixes.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

function normaliseHost(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw.split(',')[0].trim().split(':')[0].toLowerCase();
}

function applyPortalHeaders(res: NextResponse): NextResponse {
  res.headers.set('X-Robots-Tag', 'noindex, nofollow');
  res.headers.set('Cache-Control', 'no-store');
  return res;
}

/**
 * Host-based origin isolation for production deployments.
 *
 * - PLATFORM_HOST set (e.g. platform.churchconnect.example):
 *   Serves only /platform, /login, /account/security, and password/email
 *   recovery routes. `/` redirects to /platform.
 * - APP_HOST set (e.g. app.churchconnect.example) OR PUBLIC_SITE_ENABLED=false:
 *   Serves management portals and auth only. `/` redirects to /login;
 *   public (site) routes return 404 (or redirect to EXTERNAL_WEBSITE_URL).
 *   When PLATFORM_HOST is also set, /platform returns 404 on APP_HOST.
 * - Unset (local dev / single-host preview / E2E):
 *   Keeps all routes available while still marking portal & auth routes
 *   with X-Robots-Tag: noindex, nofollow.
 */
export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const host = normaliseHost(request.headers.get('x-forwarded-host') ?? request.headers.get('host'));

  const appHost = normaliseHost(process.env.APP_HOST);
  const platformHost = normaliseHost(process.env.PLATFORM_HOST);
  const publicSiteDisabled = process.env.PUBLIC_SITE_ENABLED === 'false';
  const externalWebsiteUrl = process.env.EXTERNAL_WEBSITE_URL?.trim();

  // 1. Dedicated platform-operator host (highest privilege isolation).
  if (platformHost && host === platformHost) {
    if (pathname === '/') {
      return applyPortalHeaders(NextResponse.redirect(new URL('/platform', request.url)));
    }
    if (!matchesPrefix(pathname, PLATFORM_ALLOWED_PREFIXES)) {
      return applyPortalHeaders(new NextResponse('Not found', { status: 404 }));
    }
    return applyPortalHeaders(NextResponse.next());
  }

  // 2. Management-only app host (or explicit PUBLIC_SITE_ENABLED=false).
  const isAppHost = Boolean(appHost && host === appHost);
  if (isAppHost || publicSiteDisabled) {
    if (platformHost && matchesPrefix(pathname, ['/platform'])) {
      return applyPortalHeaders(new NextResponse('Not found', { status: 404 }));
    }
    if (pathname === '/') {
      return applyPortalHeaders(NextResponse.redirect(new URL('/login', request.url)));
    }
    if (matchesPrefix(pathname, SITE_PREFIXES)) {
      if (externalWebsiteUrl) {
        try {
          const target = new URL(pathname, externalWebsiteUrl);
          return NextResponse.redirect(target);
        } catch {
          // Malformed EXTERNAL_WEBSITE_URL — fall through to 404.
        }
      }
      return applyPortalHeaders(new NextResponse('Not found', { status: 404 }));
    }
    return applyPortalHeaders(NextResponse.next());
  }

  // 3. Unified/default host: still block search indexing on portal & auth pages.
  const res = NextResponse.next();
  if (matchesPrefix(pathname, NOINDEX_PREFIXES)) {
    return applyPortalHeaders(res);
  }
  return res;
}

export const config = {
  matcher: [
    // Skip Next.js internals, API proxy rewrites, and static assets.
    '/((?!api|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)',
  ],
};
