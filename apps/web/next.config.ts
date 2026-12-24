import type { NextConfig } from 'next';

const apiInternal = process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:4000/v1';

const nextConfig: NextConfig = {
  // The API server runs behind this app: browser requests go to the
  // same origin under /api/v1 and are proxied to the NestJS service.
  async rewrites() {
    return [
      {
        source: '/api/v1/:path*',
        destination: `${apiInternal}/:path*`,
      },
    ];
  },
  // The preview gateway forwards a different host header in development.
  allowedDevOrigins: ['127.0.0.1', 'localhost', '*.space-z.ai'],
  // Audit round 4, H6: baseline content-security-policy + clickjacking
  // protection. Next.js runtime requires inline/eval scripts; everything
  // else (object, frame, base-uri) is locked down.
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          {
            key: 'Content-Security-Policy',
            value:
              "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
