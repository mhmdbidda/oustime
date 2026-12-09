export const ROLES = ['admin', 'scheduler', 'viewer'] as const;

export type Role = (typeof ROLES)[number];

export const roleRank: Record<Role, number> = {
  admin: 3,
  scheduler: 2,
  viewer: 1,
};

export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value);
}

export function atLeastRole(role: Role, minimum: Role): boolean {
  return roleRank[role] >= roleRank[minimum];
}

/** Admins and schedulers can create or edit operational data. */
export function canEditData(role: Role | null | undefined): boolean {
  return role === 'admin' || role === 'scheduler';
}

/** Only administrators can rename the organization or change its defaults. */
export function canManageOrganization(role: Role | null | undefined): boolean {
  return role === 'admin';
}

/** Only administrators can change roles or remove members. */
export function canManageMembers(role: Role | null | undefined): boolean {
  return role === 'admin';
}

/** Admins and schedulers can create invitations. */
export function canInviteMembers(role: Role | null | undefined): boolean {
  return role === 'admin' || role === 'scheduler';
}

/**
 * Schedulers may invite other schedulers and viewers, but never administrators.
 * This prevents privilege escalation through the invitation flow.
 */
export function canInviteRole(
  actorRole: Role | null | undefined,
  invitedRole: Role,
): boolean {
  if (actorRole === 'admin') {
    return true;
  }

  if (actorRole === 'scheduler') {
    return invitedRole !== 'admin';
  }

  return false;
}

/** A user may not remove themselves; the last admin can never be demoted or removed. */
export function canRemoveMember(
  actorRole: Role | null | undefined,
  actorUserId: string,
  targetUserId: string,
  targetRole: Role,
  adminCount: number,
): boolean {
  if (!canManageMembers(actorRole)) {
    return false;
  }

  if (actorUserId === targetUserId) {
    return false;
  }

  if (targetRole === 'admin' && adminCount <= 1) {
    return false;
  }

  return true;
}

export function canDemoteMember(
  actorRole: Role | null | undefined,
  actorUserId: string,
  targetUserId: string,
  targetRole: Role,
  newRole: Role,
  adminCount: number,
): boolean {
  if (!canManageMembers(actorRole)) {
    return false;
  }

  if (targetRole === 'admin' && newRole !== 'admin' && adminCount <= 1) {
    return false;
  }

  if (actorUserId === targetUserId && newRole !== 'admin' && adminCount <= 1) {
    return false;
  }

  return true;
}
