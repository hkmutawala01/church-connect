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
  DEMO_MODE: booleanish,
  STORAGE_DIR: z.string().min(1).default('./.data/storage'),
});

export interface AppConfig extends z.infer<typeof envSchema> {
  /** Owner/migration connection. Falls back to DATABASE_URL when the
   * deployment uses a single privileged account for both (development). */
  databaseOwnerUrl: string;
  isProduction: boolean;
  isDevelopment: boolean;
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
  }
  return config;
}

export { DEV_DATABASE_URL, DEV_DATABASE_OWNER_URL, DEVELOPMENT_JWT_SECRET, EMBEDDED_PG };
export * from './env';
