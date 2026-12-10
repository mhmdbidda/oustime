import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const locales = ['en', 'ar'] as const;
const themes = ['light', 'dark'] as const;
const viewports = [
  { name: 'mobile', width: 390, height: 844 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'desktop', width: 1440, height: 900 },
] as const;

const sampleId = '00000000-0000-4000-8000-000000000000';

const allRoutes = [
  '/',
  '/login',
  '/signup',
  '/forgot-password',
  '/reset-password',
  '/onboarding',
  '/invite/invalid-token',
  '/dashboard',
  '/data',
  '/data/doctors',
  '/data/import',
  '/generate',
  '/constraints',
  '/schedules',
  `/schedules/${sampleId}`,
  `/schedules/${sampleId}/edit`,
  `/schedules/${sampleId}/versions`,
  `/schedules/${sampleId}/versions/compare`,
  `/schedules/${sampleId}/graph`,
  '/benchmark',
  '/assistant',
  '/settings',
  '/share/invalid-token',
  '/this-page-does-not-exist',
] as const;

const routes = process.env.PHASE8_ROUTE ? [process.env.PHASE8_ROUTE] : [...allRoutes];

async function preparePage(page: Page, locale: 'en' | 'ar', theme: 'light' | 'dark') {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript((nextTheme) => {
    window.localStorage.setItem('theme', nextTheme);
  }, theme);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/${locale}`);
  await page.evaluate((nextTheme) => {
    document.documentElement.classList.toggle('dark', nextTheme === 'dark');
    document.documentElement.classList.toggle('light', nextTheme !== 'dark');
  }, theme);
}

test.describe('Phase 8 responsive + accessibility matrix', () => {
  test('every page renders in English/Arabic, light/dark, mobile/tablet/desktop without horizontal page overflow', async ({
    page,
  }) => {
    test.setTimeout(480_000);
    await preparePage(page, 'en', 'light');
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));

    for (const locale of locales) {
      for (const theme of themes) {
        for (const viewport of viewports) {
          await page.setViewportSize({ width: viewport.width, height: viewport.height });
          for (const route of routes) {
            pageErrors.length = 0;
            await page.goto(`/${locale}${route}`, { waitUntil: 'domcontentloaded' });
            await page.evaluate((nextTheme) => {
              document.documentElement.classList.toggle('dark', nextTheme === 'dark');
              document.documentElement.classList.toggle('light', nextTheme !== 'dark');
            }, theme);

            await expect(page.locator('html')).toHaveAttribute('lang', locale);
            await expect(page.locator('html')).toHaveAttribute(
              'dir',
              locale === 'ar' ? 'rtl' : 'ltr',
            );
            await expect(page.locator('h1').first(), `${route} h1`).toBeVisible();
            await expect(page.locator('h1'), `${route} single h1`).toHaveCount(1);

            const horizontalOverflow = await page.evaluate(
              () => document.documentElement.scrollWidth > window.innerWidth + 1,
            );
            expect(
              horizontalOverflow,
              `${locale} ${theme} ${viewport.name} ${route} horizontal page overflow`,
            ).toBe(false);
            expect(pageErrors, `${locale} ${theme} ${viewport.name} ${route}`).toEqual([]);
          }
        }
      }
    }
  });

  test('keyboard focus + axe checks in both languages, themes, and responsive widths on shared routes', async ({
    page,
  }) => {
    test.setTimeout(240_000);
    const sharedRoutes = [
      '/',
      '/login',
      '/signup',
      '/dashboard',
      '/data',
      '/generate',
      '/schedules',
    ];
    for (const locale of locales) {
      for (const theme of themes) {
        for (const viewport of viewports) {
          await page.setViewportSize({ width: viewport.width, height: viewport.height });
          await preparePage(page, locale, theme);
          for (const route of sharedRoutes) {
            await page.goto(`/${locale}${route}`, { waitUntil: 'domcontentloaded' });
            await page.evaluate((nextTheme) => {
              document.documentElement.classList.toggle('dark', nextTheme === 'dark');
              document.documentElement.classList.toggle('light', nextTheme !== 'dark');
            }, theme);
            await page.locator('h1').first().waitFor({ state: 'visible' });
            await page.keyboard.press('Tab');
            const focusIsVisible = await page.evaluate(() => {
              const active = document.activeElement;
              return active instanceof HTMLElement && active !== document.body;
            });
            expect(focusIsVisible, `${locale} ${theme} ${viewport.name} ${route}`).toBe(true);

            const results = await new AxeBuilder({ page }).analyze();
            expect(
              results.violations.map((violation) => ({
                id: violation.id,
                impact: violation.impact,
                help: violation.help,
                nodes: violation.nodes.slice(0, 3).map((node) => node.target),
              })),
              `${locale} ${theme} ${viewport.name} ${route}`,
            ).toEqual([]);
          }
        }
      }
    }
  });

  test('schedule editor keyboard-move form and shortcuts are present when schedule editing renders', async ({
    page,
  }) => {
    await preparePage(page, 'en', 'light');
    await page.goto(`/en/schedules/${sampleId}/edit`, { waitUntil: 'domcontentloaded' });
    // In an unconfigured/empty workspace this is an empty/error state; in a
    // populated workspace verify the actual keyboard alternative + shortcuts.
    const keyboardTitle = page.getByRole('heading', { name: 'Move without dragging' });
    if (await keyboardTitle.isVisible()) {
      await expect(page.locator('#keyboard-session')).toBeVisible();
      await expect(page.locator('#keyboard-day')).toBeVisible();
      await expect(page.locator('#keyboard-period')).toBeVisible();
      await expect(page.locator('#keyboard-room')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Move session' })).toBeVisible();
      await page.keyboard.press('Escape');
    }
  });
});
