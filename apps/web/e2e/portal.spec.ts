import { expect, test } from '@playwright/test';

/**
 * Smoke E2E (R3): the public site renders and a staff sign-in reaches the
 * admin dashboard. Requires the seeded local stack (see playwright.config.ts).
 */
test('public home shows the church brand and calls to action', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
  await expect(page.getByText(/plan a visit|visit|worship/i).first()).toBeVisible();
});

test('staff login reaches the admin dashboard KPIs', async ({ page }) => {
  await page.goto('/login');
  // Dev-mode SSR renders the form before React hydrates; clicking too early
  // submits it natively. networkidle waits for the on-mount demo-accounts
  // fetch — a reliable hydration signal.
  // Dev-mode hydration race: an early click submits the form NATIVELY
  // (GET /login?) before React attaches its handler. Retry until the real
  // /api/v1/auth/login fetch fires — the reliable "hydrated and submitted"
  // signal.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await page.getByLabel(/email/i).fill('admin@hkm.example');
    await page.getByLabel(/password/i).fill('Demo!1234');
    const loginRequest = page
      .waitForRequest((r) => r.url().includes('/api/v1/auth/login'), { timeout: 8_000 })
      .catch(() => null);
    await page.getByRole('button', { name: /sign in/i }).click();
    if (await loginRequest) break;
    await page.waitForURL(/\/login/, { timeout: 5_000 }).catch(() => undefined);
  }
  await expect(page).toHaveURL(/admin/, { timeout: 15_000 });
  await expect(page.getByText('Total Members')).toBeVisible();
});
