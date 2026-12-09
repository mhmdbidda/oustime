import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { env } from '@/lib/env';
import { isLocale } from '@/lib/locale';
import { safeRedirectPath } from '@/lib/utils';

/**
 * Supabase auth callback. Exchanges the PKCE code for a session and forwards
 * the visitor to a locale-aware destination. All destinations are validated
 * to prevent open redirects.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get('code');
  const next = safeRedirectPath(searchParams.get('next'), '/en/dashboard');
  const segments = next.split('/').filter(Boolean);
  const candidate = segments[0] ?? '';
  const locale = isLocale(candidate) ? candidate : 'en';
  const target = isLocale(candidate) ? next : `/${locale}/dashboard`;
  const failure = new URL(`/${locale}/login?error=invalidLink`, origin);

  if (!env.isSupabaseConfigured) {
    return NextResponse.redirect(failure);
  }

  if (searchParams.get('error')) {
    return NextResponse.redirect(failure);
  }

  if (!code) {
    return NextResponse.redirect(failure);
  }

  try {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);

    if (error) {
      return NextResponse.redirect(failure);
    }
  } catch {
    return NextResponse.redirect(failure);
  }

  return NextResponse.redirect(new URL(target, origin));
}
