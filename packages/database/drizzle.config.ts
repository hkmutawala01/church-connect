import type { Config } from 'drizzle-kit';

export default {
  schema: './src/schema/index.ts',
  out: './drizzle',
  dialect: 'postgresql',
  dbCredentials: {
    url:
      process.env.DATABASE_OWNER_URL ??
      'postgres://postgres:postgres@127.0.0.1:5160/church_connect',
  },
} satisfies Config;
