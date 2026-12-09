import 'server-only';
import { revalidatePath } from 'next/cache';
import type { DataEntity } from '@/lib/data/types';

/** Revalidates the data overview, the entity section, and dashboards. */
export function revalidateData(locale: string, entity?: DataEntity): void {
  revalidatePath(`/${locale}/data`);
  if (entity) {
    revalidatePath(`/${locale}/data/${entity}`);
  }
  revalidatePath(`/${locale}/dashboard`);

  if (locale !== 'en') {
    revalidatePath(`/en/data`);
    revalidatePath(`/en/dashboard`);
    if (entity) revalidatePath(`/en/data/${entity}`);
  }
  if (locale !== 'ar') {
    revalidatePath(`/ar/data`);
    revalidatePath(`/ar/dashboard`);
    if (entity) revalidatePath(`/ar/data/${entity}`);
  }
}
