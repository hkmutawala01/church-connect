import path from 'node:path';
import { defineConfig } from 'vitest/config';

/**
 * API integration tests run against a REAL PostgreSQL (migrated + seeded),
 * booting the actual NestJS application module. The aliases let the global
 * setup reuse the database package's migration/seed scripts directly.
 */
export default defineConfig({
  resolve: {
    alias: {
      '@database-scripts': path.resolve(__dirname, '../../packages/database/scripts'),
      '@database-src': path.resolve(__dirname, '../../packages/database/src'),
    },
  },
  test: {
    globalSetup: path.resolve(__dirname, 'test/setup.ts'),
    fileParallelism: false, // one booted app at a time against the shared DB
    testTimeout: 30_000,
    hookTimeout: 60_000,
    include: ['test/**/*.test.ts'],
  },
});
