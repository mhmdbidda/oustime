'use server';

import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { getSessionContext } from '@/lib/auth/session';
import { env } from '@/lib/env';
import {
  canDemoteMember,
  canInviteMembers,
  canInviteRole,
  canManageOrganization,
  canManageMembers,
  canRemoveMember,
} from '@/lib/permissions';
import {
  fieldErrorsFromZod,
  mapDatabaseError,
  readLocale,
  readText,
} from '@/lib/actions/shared';
import { readOrgLogoUpload, removeOrgLogoObject, uploadOrgLogo } from '@/lib/actions/org-logo';
import type {
  AuthActionState,
  InviteActionState,
  MutationResult,
} from '@/lib/actions/types';
import {
  inviteIdSchema,
  inviteMemberSchema,
  localeSchema,
  membershipIdSchema,
  updateMemberRoleSchema,
  updateOrganizationSchema,
  updateProfileSchema,
} from '@/lib/validations';
import { isLocale } from '@/lib/locale';

const LOCALE_COOKIE = 'NEXT_LOCALE';
const LOCALE_MAX_AGE = 60 * 60 * 24 * 365;

function actionError(code: string, fieldErrors?: Record<string, string>): AuthActionState {
  return { status: 'error', code, fieldErrors };
}

function mutationError(code: string): MutationResult {
  return { ok: false, code };
}

export async function updateProfileAction(
  _previous: AuthActionState,
  formData: FormData,
): Promise<AuthActionState> {
  const locale = readLocale(formData);
  const context = await getSessionContext();

  if (!context) {
    return actionError('notAuthenticated');
  }

  const parsed = updateProfileSchema.safeParse({
    fullName: readText(formData, 'fullName'),
  });

  if (!parsed.success) {
    return actionError('invalidInput', fieldErrorsFromZod(parsed.error));
  }

  const supabase = await createClient();
  const profileLocale = isLocale(context.profile?.locale) ? context.profile.locale : locale;

  const { error } = await supabase.from('profiles').upsert(
    {
      id: context.user.id,
      full_name: parsed.data.fullName,
      locale: profileLocale,
      active_organization_id: context.active?.organization.id ?? null,
    },
    { onConflict: 'id' },
  );

  if (error) {
    return actionError(mapDatabaseError(error.message, error.code));
  }

  revalidatePath(`/${locale}/settings`);
  revalidatePath(`/${locale}/dashboard`);

  return { status: 'success' };
}

export async function updateOrganizationAction(
  _previous: AuthActionState,
  formData: FormData,
): Promise<AuthActionState> {
  const locale = readLocale(formData);
  const context = await getSessionContext();

  if (!context?.active) {
    return actionError('notAuthenticated');
  }

  if (!canManageOrganization(context.role)) {
    return actionError('unauthorized');
  }

  const parsed = updateOrganizationSchema.safeParse({
    organizationId: context.active.organization.id,
    name: readText(formData, 'name'),
    nameAr: readText(formData, 'nameAr') || undefined,
    slug: readText(formData, 'slug'),
    locale: readText(formData, 'primaryLocale'),
  });

  if (!parsed.success) {
    return actionError('invalidInput', fieldErrorsFromZod(parsed.error));
  }

  const logoUpload = await readOrgLogoUpload(formData);

  if (logoUpload.status === 'invalid') {
    return actionError('invalidInput', { logo: logoUpload.code });
  }

  const removeLogo = readText(formData, 'removeLogo') === '1' && logoUpload.status !== 'ok';
  const supabase = await createClient();
  const previousLogoUrl = context.active.organization.logo_url;
  let nextLogoUrl: string | null | undefined;

  if (logoUpload.status === 'ok') {
    const uploadedUrl = await uploadOrgLogo(
      supabase,
      parsed.data.organizationId,
      logoUpload.file,
      logoUpload.mime,
    );

    if (!uploadedUrl) {
      return actionError('logoUploadFailed', { logo: 'logoInvalidType' });
    }

    nextLogoUrl = uploadedUrl;
  } else if (removeLogo) {
    nextLogoUrl = null;
  }

  const { error } = await supabase
    .from('organizations')
    .update({
      name: parsed.data.name,
      name_ar: parsed.data.nameAr ?? null,
      slug: parsed.data.slug,
      primary_locale: parsed.data.locale,
      ...(nextLogoUrl !== undefined ? { logo_url: nextLogoUrl } : {}),
    })
    .eq('id', parsed.data.organizationId);

  if (error) {
    if (error.code === '23505') {
      return actionError('slugTaken', { slug: 'slug' });
    }

    return actionError(mapDatabaseError(error.message, error.code));
  }

  if (nextLogoUrl !== undefined) {
    await removeOrgLogoObject(supabase, previousLogoUrl);
  }

  revalidatePath(`/${locale}/settings`);
  revalidatePath(`/${locale}/dashboard`);

  return { status: 'success' };
}

export async function inviteMemberAction(
  _previous: InviteActionState,
  formData: FormData,
): Promise<InviteActionState> {
  const locale = readLocale(formData);
  const context = await getSessionContext();

  if (!env.isSupabaseConfigured) {
    return { status: 'error', code: 'notConfigured' };
  }

  if (!context?.active) {
    return { status: 'error', code: 'notAuthenticated' };
  }

  if (!canInviteMembers(context.role)) {
    return { status: 'error', code: 'unauthorized' };
  }

  const parsed = inviteMemberSchema.safeParse({
    email: readText(formData, 'email'),
    role: readText(formData, 'role'),
  });

  if (!parsed.success) {
    return {
      status: 'error',
      code: 'invalidInput',
      fieldErrors: fieldErrorsFromZod(parsed.error),
    };
  }

  if (!canInviteRole(context.role, parsed.data.role)) {
    return { status: 'error', code: 'unauthorized' };
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from('invitations')
    .insert({
      organization_id: context.active.organization.id,
      email: parsed.data.email.toLowerCase(),
      role: parsed.data.role,
      invited_by: context.user.id,
    })
    .select('id, token, email, role, expires_at')
    .maybeSingle();

  if (error || !data) {
    if (error?.code === '23505') {
      return { status: 'error', code: 'inviteExists' };
    }

    return {
      status: 'error',
      code: mapDatabaseError(error?.message, error?.code),
    };
  }

  revalidatePath(`/${locale}/settings`);

  return {
    status: 'success',
    invitation: {
      id: data.id,
      token: data.token,
      email: data.email,
      role: data.role,
      expiresAt: data.expires_at,
    },
  };
}

export async function updateMemberRoleAction(input: {
  membershipId: string;
  role: string;
}): Promise<MutationResult> {
  const parsed = updateMemberRoleSchema.safeParse(input);

  if (!parsed.success) {
    return mutationError('invalidInput');
  }

  const context = await getSessionContext();

  if (!context?.active) {
    return mutationError('notAuthenticated');
  }

  if (!canManageMembers(context.role)) {
    return mutationError('unauthorized');
  }

  const supabase = await createClient();
  const { data: target } = await supabase
    .from('memberships')
    .select('*')
    .eq('id', parsed.data.membershipId)
    .eq('organization_id', context.active.organization.id)
    .maybeSingle();

  if (!target) {
    return mutationError('notFound');
  }

  if (target.role === parsed.data.role) {
    return { ok: true };
  }

  const { count } = await supabase
    .from('memberships')
    .select('*', { count: 'exact', head: true })
    .eq('organization_id', context.active.organization.id)
    .eq('role', 'admin');

  const adminCount = count ?? 0;

  if (
    !canDemoteMember(
      context.role,
      context.user.id,
      target.user_id,
      target.role,
      parsed.data.role,
      adminCount,
    )
  ) {
    return mutationError('lastAdmin');
  }

  const { error } = await supabase
    .from('memberships')
    .update({ role: parsed.data.role })
    .eq('id', target.id)
    .eq('organization_id', context.active.organization.id);

  if (error) {
    return mutationError(mapDatabaseError(error.message, error.code));
  }

  revalidatePath(`/en/settings`);
  revalidatePath(`/ar/settings`);

  return { ok: true };
}

export async function removeMemberAction(input: {
  membershipId: string;
}): Promise<MutationResult> {
  const parsed = membershipIdSchema.safeParse(input);

  if (!parsed.success) {
    return mutationError('invalidInput');
  }

  const context = await getSessionContext();

  if (!context?.active) {
    return mutationError('notAuthenticated');
  }

  if (!canManageMembers(context.role)) {
    return mutationError('unauthorized');
  }

  const supabase = await createClient();
  const { data: target } = await supabase
    .from('memberships')
    .select('*')
    .eq('id', parsed.data.membershipId)
    .eq('organization_id', context.active.organization.id)
    .maybeSingle();

  if (!target) {
    return mutationError('notFound');
  }

  const { count } = await supabase
    .from('memberships')
    .select('*', { count: 'exact', head: true })
    .eq('organization_id', context.active.organization.id)
    .eq('role', 'admin');

  const adminCount = count ?? 0;

  if (
    !canRemoveMember(
      context.role,
      context.user.id,
      target.user_id,
      target.role,
      adminCount,
    )
  ) {
    return mutationError(target.user_id === context.user.id ? 'cannotRemoveSelf' : 'lastAdmin');
  }

  const { error } = await supabase
    .from('memberships')
    .delete()
    .eq('id', target.id)
    .eq('organization_id', context.active.organization.id);

  if (error) {
    return mutationError(mapDatabaseError(error.message, error.code));
  }

  revalidatePath(`/en/settings`);
  revalidatePath(`/ar/settings`);

  return { ok: true };
}

export async function revokeInvitationAction(input: {
  inviteId: string;
}): Promise<MutationResult> {
  const parsed = inviteIdSchema.safeParse(input);

  if (!parsed.success) {
    return mutationError('invalidInput');
  }

  const context = await getSessionContext();

  if (!context?.active) {
    return mutationError('notAuthenticated');
  }

  if (!canManageMembers(context.role)) {
    return mutationError('unauthorized');
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from('invitations')
    .update({ status: 'revoked' })
    .eq('id', parsed.data.inviteId)
    .eq('organization_id', context.active.organization.id)
    .eq('status', 'pending')
    .select('id')
    .maybeSingle();

  if (error) {
    return mutationError(mapDatabaseError(error.message, error.code));
  }

  if (!data) {
    return mutationError('notFound');
  }

  revalidatePath(`/en/settings`);
  revalidatePath(`/ar/settings`);

  return { ok: true };
}

export async function setLocalePreferenceAction(localeInput: string): Promise<MutationResult> {
  const parsed = localeSchema.safeParse(localeInput);

  if (!parsed.success) {
    return mutationError('invalidInput');
  }

  const store = await cookies();
  store.set(LOCALE_COOKIE, parsed.data, {
    path: '/',
    maxAge: LOCALE_MAX_AGE,
    sameSite: 'lax',
  });

  const context = await getSessionContext();

  if (context) {
    const supabase = await createClient();
    await supabase.from('profiles').update({ locale: parsed.data }).eq('id', context.user.id);
  }

  return { ok: true };
}

export async function setThemePreferenceAction(themeInput: string): Promise<MutationResult> {
  const parsed = z.enum(['light', 'dark', 'system']).safeParse(themeInput);

  if (!parsed.success) {
    return mutationError('invalidInput');
  }

  const context = await getSessionContext();

  if (context) {
    const supabase = await createClient();
    await supabase.from('profiles').update({ theme: parsed.data }).eq('id', context.user.id);
  }

  return { ok: true };
}

export async function switchOrganizationAction(organizationId: string): Promise<MutationResult> {
  const parsed = z.string().uuid('generic').safeParse(organizationId);

  if (!parsed.success) {
    return mutationError('invalidInput');
  }

  const context = await getSessionContext();

  if (!context) {
    return mutationError('notAuthenticated');
  }

  const membership = context.memberships.find(
    (entry) => entry.organization.id === parsed.data,
  );

  if (!membership) {
    return mutationError('unauthorized');
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from('profiles')
    .update({ active_organization_id: parsed.data })
    .eq('id', context.user.id);

  if (error) {
    return mutationError(mapDatabaseError(error.message, error.code));
  }

  revalidatePath(`/en/dashboard`);
  revalidatePath(`/ar/dashboard`);
  revalidatePath(`/en/settings`);
  revalidatePath(`/ar/settings`);

  return { ok: true };
}
