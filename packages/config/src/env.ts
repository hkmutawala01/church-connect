import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DEV_DATABASE_URL, DEV_DATABASE_OWNER_URL, DEVELOPMENT_JWT_SECRET } from './constants';

/**
 * Development environment bootstrap for applications (API, web).
 * Loads `<repo>/.env` when present, then applies the same development
 * defaults as the database scripts so `pnpm dev:api` works out of the box.
 * In production, real environment variables must already be set.
 */
export function loadDevelopmentEnv(repoRoot: string): void {
  const envPath = path.join(repoRoot, '.env');
  if (fs.existsSync(envPath)) {
    for (const line of fs.readFileSync(envPath, 'utf8').split('\n')) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq === -1) continue;
      const key = trimmed.slice(0, eq).trim();
      const value = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
      if (!(key in process.env)) process.env[key] = value;
    }
  }
  // Ignore non-PostgreSQL DATABASE_URL values that may leak in from an
  // unrelated environment (development only). Production URLs are validated
  // strictly by loadAppConfig().
  if (process.env.DATABASE_URL && !/^postgres(ql)?:\/\//.test(process.env.DATABASE_URL)) {
    delete process.env.DATABASE_URL;
  }
  if (process.env.NODE_ENV !== 'production') {
    // Audit round 4, M11: no silent 'development' default — a deployed
    // process that forgot NODE_ENV must fail loudly instead of quietly
    // enabling development conveniences. (Dev/test entrypoints set it
    // explicitly; the Docker images set production.)
    if (!process.env.NODE_ENV) {
      throw new Error(
        'NODE_ENV is not set — refusing to guess. Set NODE_ENV=production (deployments) or development/test (local).',
      );
    }
    process.env.DATABASE_URL ??= DEV_DATABASE_URL;
    process.env.DATABASE_OWNER_URL ??= DEV_DATABASE_OWNER_URL;
    process.env.ENCRYPTION_KEY ??= createHash('sha256').update('church-connect-development-encryption-key').digest('hex');
    process.env.JWT_SECRET ??= DEVELOPMENT_JWT_SECRET;
    process.env.DEMO_MODE ??= 'true';
    process.env.STORAGE_DIR ??= path.join(repoRoot, '.data', 'storage');
  }
}
