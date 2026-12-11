import { expect, test } from '@playwright/test';

/**
 * Guard: a schedule view whose Unscheduled sessions list is long (65 items
 * in the original report) must not inflate the document scroll height
 * beyond the visible main region. The list overflow previously propagated
 * through grid/flex ancestors (min-height:auto) leaving screens of blank
 * scroll below the cards.
 *
 * Runs only when pointed at a real workspace (skipped otherwise):
 *   PLAYWRIGHT_LIVE=1 E2E_USER_EMAIL=… E2E_USER_PASSWORD=… E2E_SCHEDULE_ID=…
 */
const enabled =
  process.env.PLAYWRIGHT_LIVE === '1' &&
  Boolean(process.env.E2E_USER_EMAIL) &&
  Boolean(process.env.E2E_USER_PASSWORD) &&
  Boolean(process.env.E2E_SCHEDULE_ID);

test.describe('schedule view scroll height guard', () => {
  test.skip(!enabled, 'Requires PLAYWRIGHT_LIVE=1 and E2E_USER_*/E2E_SCHEDULE_ID env vars.');

  test('document height stays within 100px of the main region at 1920x1080', async ({ page }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto('/en/login');
    await page.getByLabel('Email').fill(process.env.E2E_USER_EMAIL ?? '');
    await page.getByLabel('Password', { exact: true }).fill(process.env.E2E_USER_PASSWORD ?? '');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForURL(/\/en\/dashboard/, { timeout: 30_000 });

    const scheduleId = process.env.E2E_SCHEDULE_ID;
    for (const suffix of ['', '?view=building']) {
      await page.goto(`/en/schedules/${scheduleId}${suffix}`);
      await page.waitForTimeout(1500);
      const excess = await page.evaluate(() => {
        const main = document.querySelector('main');
        if (!main) return 0;
        const rect = main.getBoundingClientRect();
        return document.documentElement.scrollHeight - (rect.bottom + window.scrollY);
      });
      expect(excess, `view ${suffix || 'group'} excess`).toBeLessThanOrEqual(100);
    }

    // Windowing: at most 12 unscheduled items rendered until expanded.
    const rendered = await page
      .locator('ul.contain-paint > li')
      .count()
      .catch(() => 0);
    expect(rendered).toBeLessThanOrEqual(12);
  });
});
