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
};

export default nextConfig;
