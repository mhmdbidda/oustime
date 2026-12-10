import type { ZodError } from 'zod';
import type { Locale } from '@/i18n/routing';
import { resolveLocale } from '@/lib/locale';

export function fieldErrorsFromZod(error: ZodError): Record<string, string> {
  const fieldErrors: Record<string, string> = {};

  for (const issue of error.issues) {
    const firstSegment = issue.path[0];
    const field = typeof firstSegment === 'string' ? firstSegment : String(firstSegment ?? '');
    if (field && !fieldErrors[field]) fieldErrors[field] = issue.message;
  }

  return fieldErrors;
}

export function readLocale(formData: FormData): Locale {
  const value = formData.get('locale');
  return resolveLocale(typeof value === 'string' ? value : null);
}

export function readText(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === 'string' ? value.trim() : '';
}

export function mapAuthError(message: string | undefined, status: number | undefined): string {
  const normalized = (message ?? '').toLowerCase();

  if (
    normalized.includes('invalid login credentials') ||
    normalized.includes('invalid credentials')
  ) {
    return 'invalidCredentials';
  }

  if (normalized.includes('email not confirmed')) {
    return 'emailNotConfirmed';
  }

  if (
    normalized.includes('already registered') ||
    normalized.includes('already exists') ||
    normalized.includes('user already')
  ) {
    return 'emailExists';
  }

  if (
    normalized.includes('password should be') ||
    normalized.includes('weak password') ||
    normalized.includes('password is too short')
  ) {
    return 'weakPassword';
  }

  if (
    normalized.includes('rate limit') ||
    normalized.includes('too many requests') ||
    status === 429
  ) {
    return 'rateLimited';
  }

  return 'generic';
}

export function mapDatabaseError(message: string | undefined, code?: string): string {
  const normalized = (message ?? '').toLowerCase();

  if (normalized.includes('last_admin')) {
    return 'lastAdmin';
  }

  if (code === '42501' || normalized.includes('row-level security')) {
    return 'unauthorized';
  }

  if (code === '23505' || normalized.includes('duplicate key')) {
    return 'duplicate';
  }

  return 'generic';
}

export function settingsError(code: string, fieldErrors?: Record<string, string>) {
  return { status: 'error' as const, code, fieldErrors };
}

export function settingsSuccess() {
  return { status: 'success' as const };
}
