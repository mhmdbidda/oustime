import type { MemberRole } from '@/types/database';

export type AuthActionState = {
  status: 'idle' | 'error' | 'success';
  code?: string;
  fieldErrors?: Record<string, string>;
  email?: string;
};

export const initialAuthState: AuthActionState = { status: 'idle' };

export type InvitationSummary = {
  id: string;
  token: string;
  email: string;
  role: MemberRole;
  expiresAt: string;
};

export type InviteActionState = {
  status: 'idle' | 'error' | 'success';
  code?: string;
  fieldErrors?: Record<string, string>;
  invitation?: InvitationSummary;
};

export const initialInviteState: InviteActionState = { status: 'idle' };

export type GoogleAuthResult =
  | { status: 'success'; url: string }
  | { status: 'error'; code: string };

export type MutationResult = { ok: true } | { ok: false; code: string };

export type OnboardingActionState = {
  status: 'idle' | 'error';
  code?: string;
  fieldErrors?: Record<string, string>;
};

export const initialOnboardingState: OnboardingActionState = { status: 'idle' };
