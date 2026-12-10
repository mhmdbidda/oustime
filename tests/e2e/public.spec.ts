import { test, expect } from '@playwright/test';

test.describe('locale routing and landing page', () => {
  test('redirects the root path to a supported locale', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveURL(/\/(en|ar)(\/|$)/);
  });

  test('renders the English landing page left-to-right', async ({ page }) => {
    await page.goto('/en');

    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/clash-free schedules/i);
    await expect(page.getByRole('link', { name: /get started/i }).first()).toBeVisible();
  });

  test('renders the Arabic landing page right-to-left', async ({ page }) => {
    await page.goto('/ar');

    await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('جداول خالية من التعارض');
  });
});

test.describe('authentication pages', () => {
  test('renders the English sign-in form', async ({ page }) => {
    await page.goto('/en/login');

    await expect(page.getByRole('heading', { level: 1, name: 'Welcome back' })).toBeVisible();
    await expect(page.getByLabel('Email')).toBeVisible();
    await expect(page.getByLabel('Password', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
  });

  test('renders the Arabic sign-in form', async ({ page }) => {
    await page.goto('/ar/login');

    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByRole('heading', { level: 1, name: 'مرحباً بعودتك' })).toBeVisible();
    await expect(page.getByLabel('البريد الإلكتروني')).toBeVisible();
  });

  test('renders signup and password recovery pages', async ({ page }) => {
    await page.goto('/en/signup');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Create your account' }),
    ).toBeVisible();
    await expect(page.getByLabel('Full name')).toBeVisible();

    await page.goto('/en/forgot-password');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Reset your password' }),
    ).toBeVisible();

    await page.goto('/en/reset-password');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Choose a new password' }),
    ).toBeVisible();
  });
});

test.describe('localized errors', () => {
  test('shows a translated not-found page', async ({ page }) => {
    await page.goto('/en/unknown-route');

    await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Back to home' })).toBeVisible();
  });
});

test.describe('workspace without Supabase credentials', () => {
  test('explains the missing configuration on the dashboard', async ({ page }) => {
    await page.goto('/en/dashboard');
    await page.waitForURL(/\/login(?:\?|$)/, { timeout: 3000 }).catch(() => undefined);
    test.skip(
      page.url().includes('/login'),
      'Supabase credentials are configured; unconfigured test does not apply.',
    );

    await expect(page.getByText('Connect your Supabase project')).toBeVisible();
    await expect(page.getByText('Connect Supabase to see live data')).toBeVisible();
  });

  test('explains the missing configuration on settings', async ({ page }) => {
    await page.goto('/en/settings');
    await page.waitForURL(/\/login(?:\?|$)/, { timeout: 3000 }).catch(() => undefined);
    test.skip(
      page.url().includes('/login'),
      'Supabase credentials are configured; unconfigured test does not apply.',
    );

    await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
    await expect(page.getByText('Connect your Supabase project')).toBeVisible();
  });
});
