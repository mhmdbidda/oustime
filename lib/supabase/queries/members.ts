import 'server-only';
import { createClient } from '@/lib/supabase/server';
import type { MembersData, PendingInvitationSummary } from '@/types/app';

export type MembersResult =
  | { status: 'ok'; data: MembersData }
  | { status: 'error' };

export async function getMembersData(
  organizationId: string,
  includeInvitations: boolean,
): Promise<MembersResult> {
  const supabase = await createClient();
  const { data: membershipRows, error: membershipError } = await supabase
    .from('memberships')
    .select('*')
    .eq('organization_id', organizationId)
    .order('created_at', { ascending: true });

  if (membershipError) {
    return { status: 'error' };
  }

  const memberships = membershipRows ?? [];
  const userIds = memberships.map((membership) => membership.user_id);
  const profileById = new Map<string, { full_name: string | null; avatar_url: string | null }>();

  if (userIds.length > 0) {
    const { data: profiles, error: profileError } = await supabase
      .from('profiles')
      .select('id, full_name, avatar_url')
      .in('id', userIds);

    if (profileError) {
      return { status: 'error' };
    }

    for (const profile of profiles ?? []) {
      profileById.set(profile.id, {
        full_name: profile.full_name,
        avatar_url: profile.avatar_url,
      });
    }
  }

  let invitations: PendingInvitationSummary[] = [];

  if (includeInvitations) {
    const { data: invitationRows, error: invitationError } = await supabase
      .from('invitations')
      .select('id, email, role, token, expires_at')
      .eq('organization_id', organizationId)
      .eq('status', 'pending')
      .order('created_at', { ascending: false });

    if (invitationError) {
      return { status: 'error' };
    }

    invitations = (invitationRows ?? []).map((invitation) => ({
      id: invitation.id,
      email: invitation.email,
      role: invitation.role,
      token: invitation.token,
      expiresAt: invitation.expires_at,
    }));
  }

  return {
    status: 'ok',
    data: {
      members: memberships.map((membership) => {
        const profile = profileById.get(membership.user_id);

        return {
          membershipId: membership.id,
          userId: membership.user_id,
          role: membership.role,
          joinedAt: membership.created_at,
          fullName: profile?.full_name ?? null,
          avatarUrl: profile?.avatar_url ?? null,
        };
      }),
      invitations,
    },
  };
}
