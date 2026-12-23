/** Shared development defaults (single source of truth). */

/** Development default for the embedded PostgreSQL started by `pnpm db:up`. */
export const DEV_DATABASE_URL = 'postgres://church_app:church_app@127.0.0.1:5160/church_connect';

export const DEV_DATABASE_OWNER_URL =
  'postgres://postgres:postgres@127.0.0.1:5160/church_connect';

export const DEVELOPMENT_JWT_SECRET = 'dev-secret-dev-secret-dev-secret-32';

/** Configuration for the embedded PostgreSQL server managed by this repo. */
export const EMBEDDED_PG = {
  version: '17.5.0-beta.15',
  port: 5160,
  user: 'postgres',
  password: 'postgres',
  database: 'church_connect',
  dataDir: '.data/pg',
} as const;
