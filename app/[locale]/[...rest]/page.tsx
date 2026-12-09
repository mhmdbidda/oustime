import { notFound } from 'next/navigation';

/**
 * Catch-all route so unknown localized paths render the translated
 * `[locale]/not-found.tsx` boundary instead of the unlocalized default page.
 */
export default function CatchAllPage() {
  notFound();
}
