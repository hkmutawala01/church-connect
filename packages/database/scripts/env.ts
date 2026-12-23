/**
 * Minimal environment bootstrap for database scripts.
 *
 * Loads `<repo>/.env` when present (never overriding real environment
 * variables) and applies development defaults so `pnpm db:*` works out of
 * the box with the embedded PostgreSQL started by `pnpm db:up`.
 */
import fs from 'node:fs';
import path from 'node:path';

export const REPO_ROOT = path.resolve(__dirname, '../../../');
export const PACKAGE_ROOT = path.resolve(__dirname, '../');

export function loadEnv(): void {
  const envPath = path.join(REPO_ROOT, '.env');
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
  // Development defaults (embedded PostgreSQL via `pnpm db:up`).
  process.env.NODE_ENV ??= 'development';
  process.env.DATABASE_URL ??= 'postgres://church_app:church_app@127.0.0.1:5160/church_connect';
  process.env.DATABASE_OWNER_URL ??=
    'postgres://postgres:postgres@127.0.0.1:5160/church_connect';
  process.env.ENCRYPTION_KEY ??= require('crypto').createHash('sha256').update('church-connect-development-encryption-key').digest('hex');
    process.env.JWT_SECRET ??= 'dev-secret-dev-secret-dev-secret-32';
  process.env.DEMO_MODE ??= 'true';
  process.env.STORAGE_DIR ??= path.join(REPO_ROOT, '.data', 'storage');
}
