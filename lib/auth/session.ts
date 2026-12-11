import { cache } from 'react';
import { redirect } from 'next/navigation';
import type { User } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/server';
import { env } from '@/lib/env';
import { isRole, type Role } from '@/lib/permissions';
import { localePath } from '@/lib/locale';
import type { Membership, Organization, Profile } from '@/types/database';

export type OrgMembership = {
  membership: Membership;
  organization: Organization;
};

export type SessionContext = {
  user: User;
  profile: Profile | null;
  memberships: OrgMembership[];
  active: OrgMembership | null;
  role: Role | null;
};

function metadataName(user: User): string | null {
  const fullName = user.user_metadata['full_name'];
  const name = user.user_metadata['name'];

  if (typeof fullName === 'string' && fullName.trim().length >= 2) {
    return fullName.trim();
  }

  if (typeof name === 'string' && name.trim().length >= 2) {
    return name.trim();
  }

  return null;
}

async function ensureProfile(user: User): Promise<Profile | null> {
  const supabase = await createClient();

  const { data: existing } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', user.id)
    .maybeSingle();

  if (existing) {
    return existing;
  }

  const locale = user.user_metadata['locale'] === 'ar' ? 'ar' : 'en';

  const { data: created } = await supabase
    .from('profiles')
    .insert({ id: user.id, full_name: metadataName(user), locale })
    .select('*')
    .maybeSingle();

  return created ?? null;
}

/**
 * Returns the authenticated user, profile, memberships and active organization.
 * Returns null when Supabase is not configured or the visitor is signed out.
 */
export const getSessionContext = cache(async (): Promise<SessionContext | null> => {
  if (!env.isSupabaseConfigured) {
    return null;
  }

  let user: User | null = null;

  try {
    const supabase = await createClient();
    const { data } = await supabase.auth.getUser();
    user = data.user;
  } catch {
    return null;
  }

  if (!user) {
    return null;
  }

  const supabase = await createClient();

  // Profile and memberships are independent reads: run them in parallel,
  // with the organization embedded in the memberships query, instead of
  // three sequential round trips (this runs on every server action).
  type MembershipWithOrganization = Membership & {
    organization: Organization | Organization[] | null;
  };
  const [profile, membershipResult] = await Promise.all([
    ensureProfile(user),
    supabase
      .from('memberships')
      .select('*, organization:organizations(*)')
      .eq('user_id', user.id)
      .order('created_at', { ascending: true }),
  ]);

  const membershipRows = (membershipResult.data ?? []) as unknown as MembershipWithOrganization[];
  const joined: OrgMembership[] = membershipRows.flatMap((membership) => {
    const organization = Array.isArray(membership.organization)
      ? membership.organization[0]
      : membership.organization;
    if (!organization) return [];
    const { organization: _embedded, ...rest } = membership;
    return [{ membership: rest as Membership, organization }];
  });

  const preferredId = profile?.active_organization_id;
  const active = joined.find((entry) => entry.organization.id === preferredId) ?? joined[0] ?? null;

  return {
    user,
    profile,
    memberships: joined,
    active,
    role: active && isRole(active.membership.role) ? active.membership.role : null,
  };
});

export async function requireSession(
  locale: string,
  options: { returnPath?: string; allowWithoutOrganization?: boolean } = {},
): Promise<SessionContext> {
  const context = await getSessionContext();
  const returnPath = options.returnPath ?? '/dashboard';

  if (!context) {
    const next = localePath(locale, returnPath);
    redirect(localePath(locale, `/login?next=${encodeURIComponent(next)}`));
  }

  if (!context.active && !options.allowWithoutOrganization) {
    redirect(localePath(locale, '/onboarding'));
  }

  return context;
}

export function isWriterRole(role: Role | null): boolean {
  return role === 'admin' || role === 'scheduler';
}

export function isAdminRole(role: Role | null): boolean {
  return role === 'admin';
}
