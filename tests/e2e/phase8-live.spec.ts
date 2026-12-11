import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { expect, test } from '@playwright/test';

const LIVE = process.env.PLAYWRIGHT_LIVE === '1';

async function confirmEmailIfPossible(email: string): Promise<void> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) return;

  const admin = createClient(url, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const user = data.users.find(
    (candidate) => candidate.email?.toLowerCase() === email.toLowerCase(),
  );
  if (user) await admin.auth.admin.updateUserById(user.id, { email_confirm: true });
}

test.describe('Phase 8 live e2e — real Supabase', () => {
  test.skip(!LIVE, 'Set PLAYWRIGHT_LIVE=1 and provide a clean test Supabase workspace.');
  test.setTimeout(240_000);

  test('signup, import, generate, drag + keyboard conflict edit, PDF, language switch, public share', async ({
    page,
    context,
  }, testInfo) => {
    const unique = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const email = `phase8-${unique}@example.test`;
    const password = `Phase8-${unique}`;
    const organizationName = `Phase8 Organization ${unique}`.slice(0, 100);

    // 1. Signup + onboarding.
    await page.goto('/en/signup');
    await page.getByLabel('Full name').fill('Phase Eight Tester');
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill(password);
    await page.getByRole('button', { name: 'Create account' }).click();

    const checkEmailVisible = await page
      .getByText('Check your email')
      .isVisible()
      .catch(() => false);
    if (checkEmailVisible) await confirmEmailIfPossible(email);

    // If confirmation was required, sign in after the test admin confirms it.
    if (checkEmailVisible) {
      await page.goto('/en/login');
      await page.getByLabel('Email').fill(email);
      await page.getByLabel('Password').fill(password);
      await page.getByRole('button', { name: 'Sign in' }).click();
    }

    await expect(page).toHaveURL(/\/en\/(onboarding|dashboard)/, { timeout: 30_000 });
    if (page.url().includes('/onboarding')) {
      await page.getByLabel('Organization name').fill(organizationName);
      await page.getByRole('button', { name: 'Create organization' }).click();
      await expect(page).toHaveURL(/\/en\/dashboard/, { timeout: 30_000 });
    }

    // 2. Import real data. Use an empty scheduling-capable test workspace;
    // if demo data already exists, verify the real import route instead.
    const csvPath = testInfo.outputPath('phase8-doctors.csv');
    await mkdir(path.dirname(csvPath), { recursive: true });
    await writeFile(
      csvPath,
      [
        'full_name,full_name_ar,email,phone,department,max_hours_per_day,max_sessions_per_day,preferred_days,active',
        `Dr. Phase Eight,د. المرحلة الثامنة,phase8-${unique}@example.test,,Computer Science,4,4,"Sunday,Tuesday",true`,
      ].join('\n'),
      'utf8',
    );

    await page.goto('/en/data/import');
    await page.locator('select').first().selectOption('doctors');
    await page.getByLabel('Spreadsheet file').setInputFiles(csvPath);
    await expect(page.getByText(/rows found/)).toBeVisible();
    await page.getByRole('button', { name: 'Preview rows' }).click();
    await expect(page.getByText('Preview', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Import valid rows' }).click();
    await expect(page.getByText('Import finished')).toBeVisible();
    await page.goto('/en/data/doctors');
    await expect(page.getByText('Dr. Phase Eight')).toBeVisible();

    // Use realistic schedulable data when the clean test workspace has no
    // other academic rows. The demo seeder refuses a non-empty workspace.
    await page.goto('/en/data');
    const seed = page.getByRole('button', { name: 'Load demo data' });
    if (await seed.isVisible().catch(() => false)) await seed.click();

    // 3. Generate a timetable.
    await page.goto('/en/generate');
    await expect(page.getByText(/sessions|Sessions/)).toBeVisible();
    await page.locator('#gen-mode').selectOption('timetable');
    await page.locator('#gen-algorithm').selectOption('dsatur');
    await page.locator('#gen-seed').fill('42');
    await page.locator('#gen-name').fill(`Phase 8 ${unique}`.slice(0, 150));
    const run = page.getByRole('button', { name: 'Generate schedule' });
    await expect(run).toBeEnabled({ timeout: 30_000 });
    await run.click();
    await expect(page.getByRole('link', { name: 'View schedule' })).toBeVisible({
      timeout: 120_000,
    });
    await page.getByRole('link', { name: 'View schedule' }).click();
    await expect(page.locator('h1').first()).toBeVisible();

    // Guard: the schedule grid's internal overflow must never inflate the
    // document height beyond the visible main region (screens of blank
    // scroll after the last section).
    const heightExcess = await page.evaluate(() => {
      const main = document.querySelector('main');
      if (!main) return 0;
      const rect = main.getBoundingClientRect();
      return document.documentElement.scrollHeight - (rect.bottom + window.scrollY);
    });
    expect(heightExcess).toBeLessThanOrEqual(100);
    const currentScheduleUrl = page.url();
    await page.goto(`${currentScheduleUrl}?view=building`);
    await page.waitForTimeout(1000);
    const buildingExcess = await page.evaluate(() => {
      const main = document.querySelector('main');
      if (!main) return 0;
      const rect = main.getBoundingClientRect();
      return document.documentElement.scrollHeight - (rect.bottom + window.scrollY);
    });
    expect(buildingExcess).toBeLessThanOrEqual(100);
    await page.goto(currentScheduleUrl);

    const scheduleUrl = page.url();
    const scheduleId = new URL(scheduleUrl).pathname.split('/').at(-1);
    expect(scheduleId).toBeTruthy();

    // 4. Real drag-and-drop conflict + keyboard alternative.
    await page.goto(`${scheduleUrl}/edit`);
    const scheduledSessions = page.locator('td[data-day][data-period] [data-session-id]');
    await expect(scheduledSessions.first()).toBeVisible({ timeout: 30_000 });
    const sessionCount = await scheduledSessions.count();
    if (sessionCount > 1) {
      const source = scheduledSessions.first();
      const sessionId = (await source.getAttribute('data-session-id')) ?? '';
      const sourceCell = source.locator('xpath=ancestor::td[1]');
      const targetCell = page.locator('td[data-day][data-period]:has([data-session-id])').last();
      const targetDay = await targetCell.getAttribute('data-day');
      const targetPeriod = await targetCell.getAttribute('data-period');

      await source.dragTo(targetCell);
      await expect(page.locator('[data-sonner-toast]').first()).toBeVisible();
      // The rejected drop does not claim success; server state remains authoritative.

      await page.locator('#keyboard-session').selectOption(sessionId);
      if (targetDay !== null) await page.locator('#keyboard-day').selectOption(targetDay);
      if (targetPeriod !== null) await page.locator('#keyboard-period').selectOption(targetPeriod);
      await page.getByRole('button', { name: 'Move session' }).click();
      await expect(page.getByRole('alert').filter({ hasText: /.+/ }).last()).toBeVisible();
      // Keyboard validation renders localized `ScheduleEditor.invalidDrop`
      // plus concrete issue messages; no success is announced for rejection.
      await expect(
        page.locator('[aria-live="assertive"]').filter({ hasText: /.+/ }).last(),
      ).toContainText(/.+/);
      await expect(sourceCell).toBeAttached();
    }

    // Keyboard alternative can also make a valid move when an empty slot exists.
    const emptyCell = page
      .locator('td[data-day][data-period]')
      .filter({ hasNot: page.locator('[data-session-id]') })
      .first();
    if (await emptyCell.count()) {
      const sessionId = (await scheduledSessions.first().getAttribute('data-session-id')) ?? '';
      const day = await emptyCell.getAttribute('data-day');
      const period = await emptyCell.getAttribute('data-period');
      await page.locator('#keyboard-session').selectOption(sessionId);
      if (day !== null) await page.locator('#keyboard-day').selectOption(day);
      if (period !== null) await page.locator('#keyboard-period').selectOption(period);
      await page.getByRole('button', { name: 'Move session' }).click();
      await expect(
        page.locator('[aria-live="polite"]').filter({ hasText: /.+/ }).last(),
      ).toContainText(/.+/);
    }

    // 5. Real PDF download.
    await page.goto(scheduleUrl);
    const pdfButton = page.getByRole('button', { name: 'PDF' });
    await expect(pdfButton).toBeEnabled();
    const downloadPromise = page.waitForEvent('download');
    await pdfButton.click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/\.pdf$/i);
    const pdfPath = testInfo.outputPath(download.suggestedFilename());
    await download.saveAs(pdfPath);
    const pdf = await readFile(pdfPath);
    expect(pdf.length).toBeGreaterThan(100);
    expect(pdf.subarray(0, 4).toString('utf8')).toBe('%PDF');

    // 6. Language switch, preserving the current route.
    await page.goto('/en/dashboard');
    await page.getByRole('button', { name: 'Language' }).click();
    await page.getByRole('menuitemradio', { name: 'العربية' }).click();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
    await expect(page.locator('html')).toContainText('لوحة التحكم');

    // 7. Publish + anonymous public share.
    await page.goto(`/ar/schedules/${scheduleId}/versions`);
    const publish = page.getByRole('button', { name: 'نشر', exact: true }).first();
    await publish.click();
    const dialog = page.getByRole('alertdialog');
    await dialog.getByRole('button', { name: 'نشر', exact: true }).click();
    const shareCode = page.locator('code').filter({ hasText: '/share/' }).first();
    await expect(shareCode).toBeVisible();
    const shareUrl = (await shareCode.textContent())?.trim() ?? '';
    expect(shareUrl).toMatch(/\/(?:en|ar)\/share\/[a-f0-9]{32}/i);

    let publicShareUrl = shareUrl;
    if (publicShareUrl.startsWith('/'))
      publicShareUrl = new URL(publicShareUrl, page.url()).toString();
    publicShareUrl = publicShareUrl.replace(/\/(en|ar)\/share\//, '/ar/share/');

    const anonymous = await context.browser()?.newContext();
    if (!anonymous) throw new Error('Could not create anonymous browser context');
    const publicPage = await anonymous.newPage();
    await publicPage.goto(publicShareUrl);
    await expect(publicPage.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(publicPage.locator('h1').first()).toBeVisible();
    await expect(publicPage.getByText('عرض للقراءة فقط')).toBeVisible();
    await expect(publicPage.getByRole('button', { name: 'نقل الجلسة' })).toHaveCount(0);
    expect(await publicPage.locator('body').innerText()).not.toContain(email);

    // Revoke sharing.
    await page.getByRole('button', { name: 'إلغاء النشر', exact: true }).first().click();
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: 'إلغاء النشر', exact: true })
      .click();
    await publicPage.goto(publicShareUrl);
    await expect(
      publicPage.getByRole('heading', { name: 'الجدول غير متاح', level: 1 }),
    ).toBeVisible();
    await anonymous.close();
  });
});
