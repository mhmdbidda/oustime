import { describe, expect, it } from 'vitest';
import {
  ROLES,
  atLeastRole,
  canDemoteMember,
  canEditData,
  canInviteMembers,
  canInviteRole,
  canManageMembers,
  canManageOrganization,
  canRemoveMember,
  isRole,
  roleRank,
} from '@/lib/permissions';

describe('role guards', () => {
  it('recognizes only the supported roles', () => {
    for (const role of ROLES) {
      expect(isRole(role)).toBe(true);
    }

    expect(isRole('owner')).toBe(false);
    expect(isRole(null)).toBe(false);
    expect(isRole(1)).toBe(false);
  });

  it('ranks roles from viewer to admin', () => {
    expect(roleRank.admin).toBeGreaterThan(roleRank.scheduler);
    expect(roleRank.scheduler).toBeGreaterThan(roleRank.viewer);
    expect(atLeastRole('admin', 'scheduler')).toBe(true);
    expect(atLeastRole('viewer', 'scheduler')).toBe(false);
  });

  it('restricts editing to admins and schedulers', () => {
    expect(canEditData('admin')).toBe(true);
    expect(canEditData('scheduler')).toBe(true);
    expect(canEditData('viewer')).toBe(false);
    expect(canEditData(null)).toBe(false);
  });

  it('reserves organization and member management for admins', () => {
    expect(canManageOrganization('admin')).toBe(true);
    expect(canManageOrganization('scheduler')).toBe(false);
    expect(canManageMembers('admin')).toBe(true);
    expect(canManageMembers('scheduler')).toBe(false);
  });

  it('lets admins and schedulers invite members', () => {
    expect(canInviteMembers('admin')).toBe(true);
    expect(canInviteMembers('scheduler')).toBe(true);
    expect(canInviteMembers('viewer')).toBe(false);
  });
});

describe('invitation escalation', () => {
  it('lets admins invite any role', () => {
    for (const role of ROLES) {
      expect(canInviteRole('admin', role)).toBe(true);
    }
  });

  it('prevents schedulers from inviting admins', () => {
    expect(canInviteRole('scheduler', 'scheduler')).toBe(true);
    expect(canInviteRole('scheduler', 'viewer')).toBe(true);
    expect(canInviteRole('scheduler', 'admin')).toBe(false);
  });

  it('prevents viewers and anonymous users from inviting', () => {
    for (const role of ROLES) {
      expect(canInviteRole('viewer', role)).toBe(false);
      expect(canInviteRole(null, role)).toBe(false);
    }
  });
});

describe('member removal safety', () => {
  const actorId = 'a0000000-0000-4000-8000-000000000001';
  const targetId = 'b0000000-0000-4000-8000-000000000002';

  it('blocks self-removal even for admins', () => {
    expect(canRemoveMember('admin', actorId, actorId, 'admin', 2)).toBe(false);
  });

  it('blocks removing the last admin', () => {
    expect(canRemoveMember('admin', actorId, targetId, 'admin', 1)).toBe(false);
    expect(canRemoveMember('admin', actorId, targetId, 'admin', 2)).toBe(true);
  });

  it('allows admins to remove non-admin members', () => {
    expect(canRemoveMember('admin', actorId, targetId, 'scheduler', 1)).toBe(true);
    expect(canRemoveMember('admin', actorId, targetId, 'viewer', 1)).toBe(true);
  });

  it('rejects non-admin actors', () => {
    expect(canRemoveMember('scheduler', actorId, targetId, 'viewer', 1)).toBe(false);
    expect(canRemoveMember(null, actorId, targetId, 'viewer', 1)).toBe(false);
  });
});

describe('member demotion safety', () => {
  const actorId = 'a0000000-0000-4000-8000-000000000001';
  const targetId = 'b0000000-0000-4000-8000-000000000002';

  it('blocks demoting the last admin', () => {
    expect(canDemoteMember('admin', actorId, targetId, 'admin', 'viewer', 1)).toBe(false);
    expect(canDemoteMember('admin', actorId, targetId, 'admin', 'viewer', 2)).toBe(true);
  });

  it('allows role changes that keep at least one admin', () => {
    expect(canDemoteMember('admin', actorId, targetId, 'scheduler', 'viewer', 1)).toBe(true);
    expect(canDemoteMember('admin', actorId, targetId, 'viewer', 'scheduler', 1)).toBe(true);
  });

  it('blocks demoting the last admin even when they are the actor', () => {
    expect(canDemoteMember('admin', actorId, actorId, 'admin', 'scheduler', 1)).toBe(false);
  });

  it('rejects non-admin actors', () => {
    expect(canDemoteMember('scheduler', actorId, targetId, 'viewer', 'scheduler', 2)).toBe(false);
  });
});
