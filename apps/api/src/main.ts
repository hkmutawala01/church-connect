import path from 'node:path';
import cookieParser from 'cookie-parser';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AllExceptionsFilter } from './common/http-exception.filter';
import { LoggingInterceptor } from './common/logging.interceptor';
import { loadDevelopmentEnv } from '@church-connect/config';
import { AppModule } from './app.module';

async function bootstrap() {
  // Works from both src/ (tsx) and dist/ (built) — apps/api/<x> → repo root.
  const repoRoot = path.resolve(__dirname, '../../..');
  loadDevelopmentEnv(repoRoot);

  const app = await NestFactory.create(AppModule, { bufferLogs: false });

  app.use(cookieParser());
  app.setGlobalPrefix('v1');
  app.enableCors({ origin: true, credentials: true });
  app.useGlobalFilters(new AllExceptionsFilter());
  app.useGlobalInterceptors(new LoggingInterceptor());
  app.enableShutdownHooks();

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

  const port = Number(process.env.API_PORT ?? 4000);
  await app.listen(port, '0.0.0.0');
  console.log(`[api] Church Connect API listening on :${port} (docs at /docs)`);
}

bootstrap().catch((err) => {
  console.error('[api] Failed to start:', err);
  process.exit(1);
});
