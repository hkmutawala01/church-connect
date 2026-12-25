/**
 * Minimal environment bootstrap for database scripts.
 *
 * Loads `<repo>/.env` when present (never overriding real environment
 * variables) and applies development defaults so `pnpm db:*` works out of
 * the box with the embedded PostgreSQL started by `pnpm db:up`.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/**
 * N1 (re-audit): scripts run from TWO layouts — the TypeScript source
 * (…/packages/database/scripts) and the compiled image layout
 * (…/packages/database/dist-scripts/scripts). Fixed `..` counts only worked
 * for the source, so in the container the migrate step could not find
 * drizzle/ and policies/. Resolve by walking up to the directory that
 * actually contains the marker.
 */
function findUp(start: string, marker: string): string {
  let dir = path.resolve(start);
  for (let i = 0; i < 8; i += 1) {
    if (fs.existsSync(path.join(dir, marker))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  throw new Error(
    `Could not locate '${marker}' above ${start} — run scripts from the repository or the shipped image layout.`,
  );
}

export const PACKAGE_ROOT = findUp(__dirname, 'drizzle');
export const REPO_ROOT = findUp(PACKAGE_ROOT, 'pnpm-workspace.yaml');

export function loadEnv(options: { developmentDefaults?: boolean } = {}): void {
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
  if (options.developmentDefaults === false) return;
  // Development defaults (embedded PostgreSQL via `pnpm db:up`).
  process.env.NODE_ENV ??= 'development';
  process.env.DATABASE_URL ??= 'postgres://church_app:church_app@127.0.0.1:5160/church_connect';
  process.env.DATABASE_OWNER_URL ??=
    'postgres://postgres:postgres@127.0.0.1:5160/church_connect';
  process.env.ENCRYPTION_KEY ??= createHash('sha256').update('church-connect-development-encryption-key').digest('hex');
    process.env.JWT_SECRET ??= 'dev-secret-dev-secret-dev-secret-32';
  process.env.DEMO_MODE ??= 'true';
  process.env.STORAGE_DIR ??= path.join(REPO_ROOT, '.data', 'storage');
}
