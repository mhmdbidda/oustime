import 'server-only';
import { revalidatePath } from 'next/cache';

/** Revalidates generation/schedule screens and the dashboard. */
export function revalidateGeneration(locale: string, scheduleId?: string): void {
  for (const current of [locale, 'en', 'ar']) {
    revalidatePath(`/${current}/generate`);
    revalidatePath(`/${current}/schedules`);
    revalidatePath(`/${current}/dashboard`);
    if (scheduleId) revalidatePath(`/${current}/schedules/${scheduleId}`);
    if (current === locale) break;
  }
  // Always cover both locales regardless of the acting locale.
  revalidatePath('/en/generate');
  revalidatePath('/ar/generate');
  revalidatePath('/en/schedules');
  revalidatePath('/ar/schedules');
  revalidatePath('/en/dashboard');
  revalidatePath('/ar/dashboard');
}
