import 'server-only';
import { createAdminClient } from '@/lib/supabase/admin';
import { inviteTokenSchema } from '@/lib/validations';
import type { Invitation } from '@/types/database';

export type PublicInvitation = {
  id: string;
  email: string;
  role: Invitation['role'];
  status: Invitation['status'];
  expiresAt: string;
  organizationName: string;
  organizationNameAr: string | null;
};

export async function getPublicInvitation(token: string): Promise<PublicInvitation | null> {
  const parsed = inviteTokenSchema.safeParse(token);

  if (!parsed.success) {
    return null;
  }

  const admin = createAdminClient();

  if (!admin) {
    return null;
  }

  const { data: invitation } = await admin
    .from('invitations')
    .select('id, email, role, status, expires_at, organization_id')
    .eq('token', parsed.data)
    .maybeSingle();

  if (!invitation) {
    return null;
  }

  const { data: organization } = await admin
    .from('organizations')
    .select('name, name_ar')
    .eq('id', invitation.organization_id)
    .maybeSingle();

  return {
    id: invitation.id,
    email: invitation.email,
    role: invitation.role,
    status: invitation.status,
    expiresAt: invitation.expires_at,
    organizationName: organization?.name ?? '',
    organizationNameAr: organization?.name_ar ?? null,
  };
}

export function isInvitationUsable(invitation: PublicInvitation): boolean {
  return invitation.status === 'pending' && new Date(invitation.expiresAt).getTime() > Date.now();
}
