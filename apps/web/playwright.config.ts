import { defineConfig } from '@playwright/test';

/**
 * E2E (R3) against the LOCAL dev stack. Start it first:
 *   pnpm db:up && pnpm db:migrate && pnpm db:seed && pnpm dev:api
 *   (separate terminal) pnpm dev:web
 * Then: npx playwright test
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  retries: 0,
  use: { baseURL: 'http://127.0.0.1:3000' },
  reporter: 'list',
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
});
