import { z } from 'zod';
import { ROLES } from '@/lib/permissions';

export const emailSchema = z
  .string()
  .trim()
  .min(1, 'required')
  .max(254, 'email')
  .email('email');

export const passwordSchema = z
  .string()
  .min(8, 'passwordMin')
  .max(72, 'passwordMax');

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'required'),
  redirectTo: z.string().optional(),
});

export const signupSchema = z.object({
  fullName: z.string().trim().min(2, 'nameMin').max(120, 'nameMax'),
  email: emailSchema,
  password: passwordSchema,
  redirectTo: z.string().optional(),
});

export const forgotPasswordSchema = z.object({
  email: emailSchema,
});

export const resetPasswordSchema = z
  .object({
    password: passwordSchema,
    confirmPassword: z.string().min(1, 'required'),
  })
  .refine((value) => value.password === value.confirmPassword, {
    path: ['confirmPassword'],
    message: 'passwordMismatch',
  });

export const localeSchema = z.enum(['en', 'ar']);

export const orgSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, 'slug')
  .max(50, 'slug')
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'slug');

export const createOrganizationSchema = z.object({
  name: z.string().trim().min(2, 'orgNameMin').max(160, 'orgNameMax'),
  nameAr: z.string().trim().max(160, 'orgNameMax').optional(),
  slug: orgSlugSchema,
  locale: localeSchema,
});

export const updateOrganizationSchema = z.object({
  organizationId: z.string().uuid('generic'),
  name: z.string().trim().min(2, 'orgNameMin').max(160, 'orgNameMax'),
  nameAr: z.string().trim().max(160, 'orgNameMax').optional(),
  slug: orgSlugSchema,
  locale: localeSchema,
});

export const updateProfileSchema = z.object({
  fullName: z.string().trim().min(2, 'nameMin').max(120, 'nameMax'),
  locale: localeSchema.optional(),
});

export const inviteMemberSchema = z.object({
  email: emailSchema,
  role: z.enum(ROLES, { errorMap: () => ({ message: 'role' }) }),
});

export const updateMemberRoleSchema = z.object({
  membershipId: z.string().uuid('generic'),
  role: z.enum(ROLES, { errorMap: () => ({ message: 'role' }) }),
});

export const membershipIdSchema = z.object({
  membershipId: z.string().uuid('generic'),
});

export const inviteIdSchema = z.object({
  inviteId: z.string().uuid('generic'),
});

export const inviteTokenSchema = z
  .string()
  .trim()
  .regex(/^[a-f0-9]{32,64}$/i, 'generic');

export type LoginInput = z.infer<typeof loginSchema>;
export type SignupInput = z.infer<typeof signupSchema>;
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
export type CreateOrganizationInput = z.infer<typeof createOrganizationSchema>;
export type UpdateOrganizationInput = z.infer<typeof updateOrganizationSchema>;
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
export type InviteMemberInput = z.infer<typeof inviteMemberSchema>;
