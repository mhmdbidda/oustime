import type { MemberRole } from '@/types/database';

export type MemberSummary = {
  membershipId: string;
  userId: string;
  role: MemberRole;
  joinedAt: string;
  fullName: string | null;
  avatarUrl: string | null;
};

export type PendingInvitationSummary = {
  id: string;
  email: string;
  role: MemberRole;
  token: string;
  expiresAt: string;
};

export type MembersData = {
  members: MemberSummary[];
  invitations: PendingInvitationSummary[];
};
