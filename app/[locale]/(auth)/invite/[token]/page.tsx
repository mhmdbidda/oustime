import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { CalendarX2, Mail, ShieldCheck, UserRound } from 'lucide-react';
import { AcceptInviteButton } from '@/components/auth/accept-invite-button';
import { SupabaseNotice } from '@/components/supabase-notice';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Link } from '@/i18n/navigation';
import { getPublicInvitation, isInvitationUsable } from '@/lib/auth/invitations';
import { getSessionContext } from '@/lib/auth/session';
import { env } from '@/lib/env';
import { localePath, resolveLocale } from '@/lib/locale';
import { formatDate } from '@/lib/utils';
import { signOutAction } from '@/lib/actions/auth';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'Auth.invite' });
  return { title: t('title', { organization: t('unknownOrganization'), role: '' }) };
}
export default async function InvitePage({
  params,
}: {
  params: Promise<{ locale: string; token: string }>;
}) {
  const { locale, token } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('Auth.invite');
  const roles = await getTranslations('Roles');
  const activeLocale = resolveLocale(locale);
  const invitePath = localePath(activeLocale, `/invite/${token}`);
  const invitation = await getPublicInvitation(token);
  const context = await getSessionContext();
  const usable = invitation ? isInvitationUsable(invitation) : false;

  if (!env.isSupabaseConfigured) {
    return <SupabaseNotice />;
  }

  if (!invitation || !usable) {
    return (
      <div className="space-y-5 rounded-xl border bg-card p-6 text-center shadow-soft">
        <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
          <CalendarX2 className="size-6" />
        </div>
        <div className="space-y-2">
          <h1 className="text-xl font-semibold">{t('invalidTitle')}</h1>
          <p className="text-sm text-muted-foreground">{t('invalidDescription')}</p>
        </div>
        <Button variant="outline" className="w-full" asChild>
          <Link href="/login">{t('backToLogin')}</Link>
        </Button>
      </div>
    );
  }

  const organizationName =
    activeLocale === 'ar' && invitation.organizationNameAr
      ? invitation.organizationNameAr
      : invitation.organizationName || t('unknownOrganization');
  const emailMatches =
    !context || !context.user.email
      ? true
      : context.user.email.toLowerCase() === invitation.email.toLowerCase();

  return (
    <div className="space-y-6 rounded-xl border bg-card p-6 shadow-soft">
      <div className="space-y-3 text-center">
        <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary">
          <Mail className="size-6" />
        </div>
        <div className="space-y-1.5">
          <h1 className="text-xl font-semibold tracking-tight">
            {t('title', { organization: organizationName })}
          </h1>
          <p className="text-sm text-muted-foreground">
            {t('description', { role: roles(invitation.role) })}
          </p>
        </div>
      </div>

      <dl className="divide-y rounded-lg border text-sm">
        <div className="flex items-center justify-between gap-3 px-4 py-3">
          <dt className="flex items-center gap-2 text-muted-foreground">
            <UserRound className="size-4" />
            {t('emailLabel')}
          </dt>
          <dd className="max-w-[60%] truncate font-medium" dir="ltr">
            {invitation.email}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-3 px-4 py-3">
          <dt className="flex items-center gap-2 text-muted-foreground">
            <ShieldCheck className="size-4" />
            {t('roleLabel')}
          </dt>
          <dd>
            <Badge variant="secondary">{roles(invitation.role)}</Badge>
          </dd>
        </div>
        <div className="flex items-center justify-between gap-3 px-4 py-3">
          <dt className="text-muted-foreground">{t('expiresLabel')}</dt>
          <dd className="font-medium">
            {formatDate(invitation.expiresAt, activeLocale, { dateStyle: 'medium' })}
          </dd>
        </div>
      </dl>

      {!emailMatches ? (
        <div className="space-y-3">
          <Alert variant="warning">
            <AlertDescription>{t('differentAccountWarning')}</AlertDescription>
          </Alert>
          <form action={signOutAction}>
            <input type="hidden" name="locale" value={activeLocale} />
            <input type="hidden" name="next" value={invitePath} />
            <Button type="submit" variant="outline" className="w-full">
              {t('switchAccount')}
            </Button>
          </form>
        </div>
      ) : context ? (
        <AcceptInviteButton token={token} />
      ) : (
        <div className="space-y-2">
          <Button className="w-full" asChild>
            <Link href={`/login?next=${encodeURIComponent(invitePath)}`}>{t('signInToAccept')}</Link>
          </Button>
          <Button variant="outline" className="w-full" asChild>
            <Link href={`/signup?next=${encodeURIComponent(invitePath)}`}>{t('createAccount')}</Link>
          </Button>
        </div>
      )}
    </div>
  );
}
