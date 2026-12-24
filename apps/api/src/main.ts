import path from 'node:path';
import cookieParser from 'cookie-parser';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AllExceptionsFilter } from './common/http-exception.filter';
import { LoggingInterceptor } from './common/logging.interceptor';
import { MetricsService } from './common/metrics.service';
import { loadDevelopmentEnv } from '@church-connect/config';
import { AppModule } from './app.module';

/**
 * Baseline security headers (PART 14). In production, HSTS and CSP are
 * additionally enforced at the ingress/reverse-proxy layer where TLS
 * terminates — see docs/production/OPERATIONS.md.
 */
function securityHeaders(req: { url?: string; headers: Record<string, string | undefined> }, res: {
  setHeader: (k: string, v: string) => void;
}, next: () => void): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
  // The OpenAPI explorer (/docs) needs inline scripts; everything else is
  // locked down. JSON API responses are unaffected by CSP either way.
  if (!(req.url ?? '').startsWith('/docs')) {
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; object-src 'none'; frame-ancestors 'none'",
    );
  }
  next();
}

/**
 * CORS: credentialed requests are ONLY accepted from explicitly trusted
 * origins. CORS_ALLOWED_ORIGINS is a comma-separated allowlist; without it,
 * production allows no cross-origin requests at all (same-origin only) and
 * development defaults to the local web + Expo dev origins.
 */
function corsOriginAllowlist(): string[] {
  const raw = process.env.CORS_ALLOWED_ORIGINS;
  if (raw) {
    return raw.split(',').map((o) => o.trim()).filter(Boolean);
  }
  if (process.env.NODE_ENV === 'production') {
    return []; // same-origin only — browsers enforce nothing cross-origin
  }
  return [
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    'http://localhost:3001',
    // Expo / React Native development clients.
    'http://localhost:8081',
    'http://localhost:19000',
    'http://localhost:19006',
  ];
}

async function bootstrap() {
  // Works from both src/ (tsx) and dist/ (built) — apps/api/<x> → repo root.
  const repoRoot = path.resolve(__dirname, '../../..');
  loadDevelopmentEnv(repoRoot);

  const app = await NestFactory.create(AppModule, { bufferLogs: false });

  // Client-IP resolution (audit round 3, H5): X-Forwarded-For is trusted
  // ONLY when the immediate peer is inside an explicitly configured proxy
  // CIDR list (TRUSTED_PROXIES) — in Kubernetes that is the ingress
  // controller's pod network, which overwrites the header with the real
  // client IP. With NO configured proxies, the header is IGNORED and the
  // socket address is used: a client rotating X-Forwarded-For values cannot
  // evade per-IP rate limits or spoof the Safaricom callback allowlist.
  // (The previous unconditional `trust proxy=1` trusted the FIRST hop from
  // the socket — on a directly exposed API that IS the attacker.)
  const expressApp = app.getHttpAdapter().getInstance() as { set: (k: string, v: unknown) => void };
  const trustedProxies = process.env.TRUSTED_PROXIES?.trim();
  if (trustedProxies) {
    expressApp.set('trust proxy', trustedProxies.split(',').map((c) => c.trim()).filter(Boolean));
  } else {
    expressApp.set('trust proxy', false);
  }

  app.use(securityHeaders);
  app.use(cookieParser());
  app.setGlobalPrefix('v1');
  const origins = corsOriginAllowlist();
  app.enableCors({
    origin: origins.length > 0 ? origins : false,
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
  });
  app.useGlobalFilters(new AllExceptionsFilter(app.get(MetricsService)));
  // The interceptor counts Prometheus metrics (audit round 3, M6) — pull the
  // shared MetricsService from the DI container.
  app.useGlobalInterceptors(new LoggingInterceptor(app.get(MetricsService)));
  app.enableShutdownHooks();

  // API docs (audit round 3, M8): Swagger is a development/testing surface.
  // In production it is disabled unless explicitly re-enabled with
  // ENABLE_SWAGGER=true (e.g. for an authenticated internal gateway).
  const swaggerEnabled = process.env.NODE_ENV !== 'production' || process.env.ENABLE_SWAGGER === 'true';
  if (swaggerEnabled) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('Church Connect API')
      .setDescription(
        'Multi-tenant church management platform API. Tenant context is derived from verified credentials; row-level security is enforced in PostgreSQL.',
      )
      .setVersion('0.1.0')
      .addBearerAuth()
      .build();
    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('docs', app, document);
  }

  const port = Number(process.env.API_PORT ?? 4000);
  await app.listen(port, '0.0.0.0');
  console.log(`[api] Church Connect API listening on :${port} (docs at /docs)`);
}

bootstrap().catch((err) => {
  console.error('[api] Failed to start:', err);
  process.exit(1);
});
