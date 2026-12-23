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
  await page.getByLabel(/email/i).fill('admin@hkm.example');
  await page.getByLabel(/password/i).fill('Demo!1234');
  await page.getByRole('button', { name: /sign in/i }).click();
  await expect(page).toHaveURL(/admin/, { timeout: 15_000 });
  await expect(page.getByText('Members')).toBeVisible();
});
