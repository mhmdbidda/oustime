import { describe, expect, it } from 'vitest';
import {
  createOrganizationSchema,
  emailSchema,
  inviteMemberSchema,
  inviteTokenSchema,
  loginSchema,
  orgSlugSchema,
  passwordSchema,
  resetPasswordSchema,
  signupSchema,
  updateMemberRoleSchema,
  updateOrganizationSchema,
  updateProfileSchema,
} from '@/lib/validations';

const uuid = 'a0000000-0000-4000-8000-000000000001';

function messageOf(result: { success: boolean; error?: { issues: { message: string }[] } }) {
  return result.success ? undefined : result.error?.issues[0]?.message;
}

describe('email and password schemas', () => {
  it('trims valid emails', () => {
    const parsed = emailSchema.safeParse('  dean@university.edu  ');
    expect(parsed.success).toBe(true);
    expect(parsed.data).toBe('dean@university.edu');
  });

  it('rejects malformed emails with a translation key', () => {
    expect(messageOf(emailSchema.safeParse('not-an-email'))).toBe('email');
    expect(messageOf(emailSchema.safeParse(''))).toBe('required');
  });

  it('enforces password bounds', () => {
    expect(passwordSchema.safeParse('strong-pass').success).toBe(true);
    expect(messageOf(passwordSchema.safeParse('short'))).toBe('passwordMin');
    expect(messageOf(passwordSchema.safeParse('a'.repeat(73)))).toBe('passwordMax');
  });
});

describe('authentication schemas', () => {
  it('accepts login input and keeps the redirect path', () => {
    const parsed = loginSchema.safeParse({
      email: 'user@university.edu',
      password: 'secret-pass',
      redirectTo: '/en/dashboard',
    });

    expect(parsed.success).toBe(true);
    expect(parsed.data?.redirectTo).toBe('/en/dashboard');
  });

  it('requires a full name on signup', () => {
    const parsed = signupSchema.safeParse({
      fullName: ' ',
      email: 'user@university.edu',
      password: 'secret-pass',
    });

    expect(parsed.success).toBe(false);
    expect(messageOf(parsed)).toBe('nameMin');
  });

  it('requires matching passwords on reset', () => {
    const parsed = resetPasswordSchema.safeParse({
      password: 'new-password',
      confirmPassword: 'other-password',
    });

    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues[0]?.path).toEqual(['confirmPassword']);
    expect(messageOf(parsed)).toBe('passwordMismatch');
  });
});

describe('organization schemas', () => {
  it('normalizes slugs to lowercase and trims whitespace', () => {
    const parsed = orgSlugSchema.safeParse('  My-University  ');
    expect(parsed.success).toBe(true);
    expect(parsed.data).toBe('my-university');
  });

  it('rejects slugs with invalid characters or length', () => {
    expect(messageOf(orgSlugSchema.safeParse('ab'))).toBe('slug');
    expect(messageOf(orgSlugSchema.safeParse('my_university'))).toBe('slug');
    expect(messageOf(orgSlugSchema.safeParse('-leading'))).toBe('slug');
    expect(messageOf(orgSlugSchema.safeParse('a'.repeat(51)))).toBe('slug');
  });

  it('validates organization creation input', () => {
    const valid = createOrganizationSchema.safeParse({
      name: 'Example University',
      nameAr: 'جامعة المثال',
      slug: 'example-university',
      locale: 'ar',
    });

    expect(valid.success).toBe(true);

    const invalid = createOrganizationSchema.safeParse({
      name: 'X',
      slug: 'valid-slug',
      locale: 'fr',
    });

    expect(invalid.success).toBe(false);
  });

  it('requires a uuid when updating an organization', () => {
    const parsed = updateOrganizationSchema.safeParse({
      organizationId: 'not-a-uuid',
      name: 'Example University',
      slug: 'example-university',
      locale: 'en',
    });

    expect(parsed.success).toBe(false);
    expect(messageOf(parsed)).toBe('generic');
  });

  it('validates profile updates', () => {
    const parsed = updateProfileSchema.safeParse({ fullName: ' Dr. Layla Hassan ' });
    expect(parsed.success).toBe(true);
    expect(parsed.data?.fullName).toBe('Dr. Layla Hassan');
    expect(messageOf(updateProfileSchema.safeParse({ fullName: 'A' }))).toBe('nameMin');
  });
});

describe('membership schemas', () => {
  it('accepts supported invitation roles only', () => {
    expect(inviteMemberSchema.safeParse({ email: 'user@university.edu', role: 'viewer' }).success).toBe(
      true,
    );
    expect(messageOf(inviteMemberSchema.safeParse({ email: 'user@university.edu', role: 'owner' }))).toBe(
      'role',
    );
  });

  it('requires uuid membership identifiers', () => {
    expect(updateMemberRoleSchema.safeParse({ membershipId: uuid, role: 'admin' }).success).toBe(true);
    expect(messageOf(updateMemberRoleSchema.safeParse({ membershipId: 'abc', role: 'admin' }))).toBe(
      'generic',
    );
  });

  it('accepts hex invitation tokens between 32 and 64 characters', () => {
    expect(inviteTokenSchema.safeParse('a'.repeat(32)).success).toBe(true);
    expect(inviteTokenSchema.safeParse('A'.repeat(64)).success).toBe(true);
    expect(inviteTokenSchema.safeParse('a'.repeat(31)).success).toBe(false);
    expect(inviteTokenSchema.safeParse('z'.repeat(32)).success).toBe(false);
  });
});
