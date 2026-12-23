import { NextResponse, type NextRequest } from 'next/server';

/**
 * First-line route protection: unauthenticated visitors never reach portal
 * pages. Full verification (token validity, membership, permissions)
 * happens server-side in every portal layout against the API.
 */
const PROTECTED_PREFIXES = ['/admin', '/pastor', '/platform', '/account'];

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (!PROTECTED_PREFIXES.some((prefix) => pathname.startsWith(prefix))) {
    return NextResponse.next();
  }
  const hasSession = request.cookies.has('cc_at') || request.cookies.has('cc_rt');
  if (!hasSession) {
    const login = new URL('/login', request.url);
    login.searchParams.set('next', pathname);
    return NextResponse.redirect(login);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ['/admin/:path*', '/pastor/:path*', '/platform/:path*', '/account/:path*'],
};
