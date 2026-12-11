'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { env, absoluteUrl } from '@/lib/env';
import { isLocale, localePath, replacePathLocale, resolveLocale } from '@/lib/locale';
import { safeRedirectPath } from '@/lib/utils';
import { fieldErrorsFromZod, mapAuthError, mapDatabaseError, readLocale, readText } from '@/lib/actions/shared';
import { readOrgLogoUpload, uploadOrgLogo } from '@/lib/actions/org-logo';
import type {
  AuthActionState,
  GoogleAuthResult,
  OnboardingActionState,
} from '@/lib/actions/types';
import {
  createOrganizationSchema,
  forgotPasswordSchema,
  inviteTokenSchema,
  loginSchema,
  resetPasswordSchema,
  signupSchema,
} from '@/lib/validations';

const LOCALE_COOKIE = 'NEXT_LOCALE';
const LOCALE_MAX_AGE = 60 * 60 * 24 * 365;

async function persistLocaleCookie(locale: string) {
  const store = await cookies();
  store.set(LOCALE_COOKIE, locale, {
    path: '/',
    maxAge: LOCALE_MAX_AGE,
    sameSite: 'lax',
  });
}

function authError(code: string, fieldErrors?: Record<string, string>): AuthActionState {
  return { status: 'error', code, fieldErrors };
}

export async function signInAction(
  _previous: AuthActionState,
  formData: FormData,
): Promise<AuthActionState> {
  const locale = readLocale(formData);

  if (!env.isSupabaseConfigured) {
    return authError('notConfigured');
  }

  const parsed = loginSchema.safeParse({
    email: readText(formData, 'email'),
    password: formData.get('password') ?? '',
    redirectTo: readText(formData, 'next') || undefined,
  });

  if (!parsed.success) {
    return authError('invalidInput', fieldErrorsFromZod(parsed.error));
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword({
    email: parsed.data.email,
    password: parsed.data.password,
  });

  if (error) {
    return authError(mapAuthError(error.message, error.status));
  }

  let profileLocale = locale;

  if (data.user) {
    const { data: profile } = await supabase
      .from('profiles')
      .select('locale')
      .eq('id', data.user.id)
      .maybeSingle();

    if (isLocale(profile?.locale)) {
      profileLocale = profile.locale;
    }
  }

  await persistLocaleCookie(profileLocale);

  const fallback = localePath(profileLocale, '/dashboard');
  const requested = safeRedirectPath(parsed.data.redirectTo, fallback);
  redirect(replacePathLocale(requested, profileLocale));
}

export async function signUpAction(
  _previous: AuthActionState,
  formData: FormData,
): Promise<AuthActionState> {
  const locale = readLocale(formData);

  if (!env.isSupabaseConfigured) {
    return authError('notConfigured');
  }

  const parsed = signupSchema.safeParse({
    fullName: readText(formData, 'fullName'),
    email: readText(formData, 'email'),
    password: formData.get('password') ?? '',
    redirectTo: readText(formData, 'next') || undefined,
  });

  if (!parsed.success) {
    return authError('invalidInput', fieldErrorsFromZod(parsed.error));
  }

  const requested = safeRedirectPath(
    parsed.data.redirectTo,
    localePath(locale, '/onboarding'),
  );
  const next = replacePathLocale(requested, locale);

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      data: {
        full_name: parsed.data.fullName,
        locale,
      },
      emailRedirectTo: absoluteUrl(
        `/auth/callback?next=${encodeURIComponent(next)}`,
      ),
    },
  });

  if (error) {
    return authError(mapAuthError(error.message, error.status));
  }

  if (data.user && data.user.identities && data.user.identities.length === 0) {
    return authError('emailExists');
  }

  if (!data.session) {
    return { status: 'success', email: parsed.data.email };
  }

  redirect(next);
}

export async function signInWithGoogleAction(formData: FormData): Promise<GoogleAuthResult> {
  if (!env.isSupabaseConfigured) {
    return { status: 'error', code: 'notConfigured' };
  }

  const locale = readLocale(formData);
  const requested = safeRedirectPath(readText(formData, 'next'), '/dashboard');
  const next = replacePathLocale(requested, locale);

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: absoluteUrl(`/auth/callback?next=${encodeURIComponent(next)}`),
      skipBrowserRedirect: true,
      queryParams: {
        access_type: 'offline',
        prompt: 'consent',
      },
    },
  });

  if (error || !data.url) {
    return { status: 'error', code: 'googleFailed' };
  }

  return { status: 'success', url: data.url };
}

export async function signOutAction(formData: FormData): Promise<void> {
  const locale = resolveLocale(readText(formData, 'locale'));

  if (env.isSupabaseConfigured) {
    const supabase = await createClient();
    await supabase.auth.signOut();
  }

  const next = safeRedirectPath(readText(formData, 'next'), localePath(locale, '/'));
  redirect(next);
}

export async function requestPasswordResetAction(
  _previous: AuthActionState,
  formData: FormData,
): Promise<AuthActionState> {
  const locale = readLocale(formData);

  if (!env.isSupabaseConfigured) {
    return authError('notConfigured');
  }

  const parsed = forgotPasswordSchema.safeParse({
    email: readText(formData, 'email'),
  });

  if (!parsed.success) {
    return authError('invalidInput', fieldErrorsFromZod(parsed.error));
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(parsed.data.email, {
    redirectTo: absoluteUrl(
      `/auth/callback?next=${encodeURIComponent(localePath(locale, '/reset-password'))}`,
    ),
  });

  if (error) {
    const code = mapAuthError(error.message, error.status);
    if (code === 'rateLimited' || code === 'notConfigured') {
      return authError(code);
    }
  }

  return { status: 'success', email: parsed.data.email };
}

export async function updatePasswordAction(
  _previous: AuthActionState,
  formData: FormData,
): Promise<AuthActionState> {
  if (!env.isSupabaseConfigured) {
    return authError('notConfigured');
  }

  const parsed = resetPasswordSchema.safeParse({
    password: formData.get('password') ?? '',
    confirmPassword: formData.get('confirmPassword') ?? '',
  });

  if (!parsed.success) {
    return authError('invalidInput', fieldErrorsFromZod(parsed.error));
  }

  const supabase = await createClient();
  const { data: userData } = await supabase.auth.getUser();

  if (!userData.user) {
    return authError('notAuthenticated');
  }

  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });

  if (error) {
    return authError(mapAuthError(error.message, error.status));
  }

  return { status: 'success' };
}

export async function createOrganizationAction(
  _previous: OnboardingActionState,
  formData: FormData,
): Promise<OnboardingActionState> {
  const locale = readLocale(formData);

  if (!env.isSupabaseConfigured) {
    return { status: 'error', code: 'notConfigured' };
  }

  const parsed = createOrganizationSchema.safeParse({
    name: readText(formData, 'name'),
    nameAr: readText(formData, 'nameAr') || undefined,
    slug: readText(formData, 'slug'),
    locale,
  });

  if (!parsed.success) {
    return {
      status: 'error',
      code: 'invalidInput',
      fieldErrors: fieldErrorsFromZod(parsed.error),
    };
  }

  const logoUpload = await readOrgLogoUpload(formData);

  if (logoUpload.status === 'invalid') {
    return {
      status: 'error',
      code: 'invalidInput',
      fieldErrors: { logo: logoUpload.code },
    };
  }

  const supabase = await createClient();
  const { data: userData } = await supabase.auth.getUser();

  if (!userData.user) {
    return { status: 'error', code: 'notAuthenticated' };
  }

  const { data: organizationId, error } = await supabase.rpc('create_organization', {
    p_name: parsed.data.name,
    p_name_ar: parsed.data.nameAr ?? null,
    p_slug: parsed.data.slug,
    p_locale: parsed.data.locale,
  });

  if (error || !organizationId) {
    const message = (error?.message ?? '').toLowerCase();

    if (message.includes('slug_taken') || error?.code === '23505') {
      return {
        status: 'error',
        code: 'slugTaken',
        fieldErrors: { slug: 'slug' },
      };
    }

    if (message.includes('invalid_name') || message.includes('invalid_slug')) {
      return { status: 'error', code: 'invalidInput' };
    }

    return { status: 'error', code: mapDatabaseError(error?.message, error?.code) };
  }

  if (logoUpload.status === 'ok') {
    const logoUrl = await uploadOrgLogo(supabase, organizationId, logoUpload.file, logoUpload.mime);

    if (!logoUrl) {
      return { status: 'error', code: 'logoUploadFailed' };
    }

    const { error: logoError } = await supabase
      .from('organizations')
      .update({ logo_url: logoUrl })
      .eq('id', organizationId);

    if (logoError) {
      return { status: 'error', code: 'logoUploadFailed' };
    }
  }

  await persistLocaleCookie(parsed.data.locale);
  redirect(localePath(parsed.data.locale, '/dashboard'));
}

export async function acceptInvitationAction(
  _previous: AuthActionState,
  formData: FormData,
): Promise<AuthActionState> {
  const locale = readLocale(formData);

  if (!env.isSupabaseConfigured) {
    return authError('notConfigured');
  }

  const parsed = inviteTokenSchema.safeParse(readText(formData, 'token'));

  if (!parsed.success) {
    return authError('invalidInvite');
  }

  const supabase = await createClient();
  const { data: userData } = await supabase.auth.getUser();

  if (!userData.user) {
    return authError('notAuthenticated');
  }

  const { data: organizationId, error } = await supabase.rpc('accept_invitation', {
    p_token: parsed.data,
  });

  if (error || !organizationId) {
    const message = (error?.message ?? '').toLowerCase();

    if (message.includes('invalid_invite')) {
      return authError('invalidInvite');
    }

    if (message.includes('invite_expired')) {
      return authError('inviteExpired');
    }

    if (message.includes('invite_revoked')) {
      return authError('inviteRevoked');
    }

    if (message.includes('invite_used')) {
      return authError('inviteUsed');
    }

    if (message.includes('invite_email_mismatch')) {
      return authError('inviteEmailMismatch');
    }

    if (message.includes('not_authenticated')) {
      return authError('notAuthenticated');
    }

    return authError(mapDatabaseError(error?.message, error?.code));
  }

  const { data: organization } = await supabase
    .from('organizations')
    .select('primary_locale')
    .eq('id', organizationId)
    .maybeSingle();

  const targetLocale = isLocale(organization?.primary_locale)
    ? organization.primary_locale
    : locale;

  await persistLocaleCookie(targetLocale);
  redirect(localePath(targetLocale, '/dashboard'));
}
