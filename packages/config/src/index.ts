import { z } from 'zod';
import { DEV_DATABASE_URL, DEV_DATABASE_OWNER_URL, DEVELOPMENT_JWT_SECRET, EMBEDDED_PG } from './constants';

/**
 * Central, validated application configuration.
 *
 * Rules:
 * - Nothing in the codebase reads `process.env` directly; everything goes
 *   through `loadAppConfig()` so misconfiguration fails loudly at boot.
 * - Defaults exist only for local development; production values must be
 *   provided explicitly (enforced below).
 */

const booleanish = z
  .enum(['true', 'false'])
  .default('false')
  .transform((v) => v === 'true');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z.string().min(1),
  DATABASE_OWNER_URL: z.string().min(1).optional(),
  API_PORT: z.coerce.number().int().positive().default(4000),
  JWT_SECRET: z.string().min(32),
  ENCRYPTION_KEY: z.string().min(16).optional(),
  /** M10 (audit 1): rotated content-encryption key. When set, new
   * confidential payloads are sealed with it (v2, scrypt-derived) while
   * legacy data stays readable with ENCRYPTION_KEY. */
  ENCRYPTION_KEY_V2: z.string().min(16).optional(),
  DEMO_MODE: booleanish,
  STORAGE_DIR: z.string().min(1).default('./.data/storage'),
  /** N4 (re-audit): SMTP connection string. When set, verification, reset
   * and invitation emails are really delivered; production REFUSES the
   * flows outright when it is missing. */
  SMTP_URL: z.string().min(1).optional(),
  MAIL_FROM: z.string().min(1).default('Church Connect <no-reply@churchconnect.example>'),
  /** Public web-app URL used to build links in emails. */
  APP_URL: z.string().url().default('http://localhost:3000'),
});

export interface AppConfig extends z.infer<typeof envSchema> {
  /** Owner/migration connection. Falls back to DATABASE_URL when the
   * deployment uses a single privileged account for both (development). */
  databaseOwnerUrl: string;
  isProduction: boolean;
  isDevelopment: boolean;
}

/** True when live Safaricom Daraja credentials are present (live giving). */
export function isLiveMpesaConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(
    env.MPESA_CONSUMER_KEY &&
    env.MPESA_CONSUMER_SECRET &&
    env.MPESA_SHORTCODE &&
    env.MPESA_PASSKEY &&
    env.MPESA_CALLBACK_BASE_URL,
  );
}

export function loadAppConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  - ${i.path.join('.') || '(root)'}: ${i.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  const cfg = parsed.data;
  const config: AppConfig = {
    ...cfg,
    databaseOwnerUrl: cfg.DATABASE_OWNER_URL ?? cfg.DATABASE_URL,
    isProduction: cfg.NODE_ENV === 'production',
    isDevelopment: cfg.NODE_ENV === 'development',
  };
  if (config.isProduction) {
    if (cfg.JWT_SECRET === DEVELOPMENT_JWT_SECRET) {
      throw new Error('JWT_SECRET must be changed from the development default in production.');
    }
    if (cfg.DEMO_MODE) {
      throw new Error('DEMO_MODE must be false in production.');
    }
    if (!cfg.ENCRYPTION_KEY) {
      throw new Error('ENCRYPTION_KEY must be set in production (32-byte hex).');
    }
    // Audit round 2, H4: the runbook REQUIRES Safaricom callback source
    // restrictions — so the application must refuse to boot into a live
    // payment configuration without them. The IP allowlist is the in-app
    // enforcement layer (the ingress restriction is the outer layer).
    if (isLiveMpesaConfigured(env) && !env.MPESA_CALLBACK_ALLOWED_IPS?.trim()) {
      throw new Error(
        'MPESA_CALLBACK_ALLOWED_IPS must be configured when live M-Pesa credentials are enabled in production. ' +
          'List Safaricom\'s callback IP ranges (see OPERATIONS.md — Safaricom callback hardening); the API will not start without them.',
      );
    }
  }
  return config;
}

export { DEV_DATABASE_URL, DEV_DATABASE_OWNER_URL, DEVELOPMENT_JWT_SECRET, EMBEDDED_PG };
export * from './env';
