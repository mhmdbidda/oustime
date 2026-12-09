import { redirect } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { AppShell, type ShellOrganization, type ShellUser } from '@/components/app/app-shell';
import { Logo } from '@/components/logo';
import { LocaleSwitcher } from '@/components/locale-switcher';
import { ThemeToggle } from '@/components/theme-toggle';
import { getSessionContext } from '@/lib/auth/session';
import { env } from '@/lib/env';
import { isRole } from '@/lib/permissions';
import { localePath } from '@/lib/locale';

export default async function AppLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  if (!env.isSupabaseConfigured) {
    const common = await getTranslations('Common');

    return (
      <div className="min-h-dvh bg-muted/20">
        <header className="border-b bg-background/85 backdrop-blur-xl">
          <div className="page-container flex h-16 items-center justify-between gap-3">
            <Logo label={common('appName')} />
            <div className="flex items-center gap-1">
              <LocaleSwitcher />
              <ThemeToggle />
            </div>
          </div>
        </header>
        <main className="page-container py-8">{children}</main>
      </div>
    );
  }

  const context = await getSessionContext();

  if (!context) {
    const next = localePath(locale, '/dashboard');
    redirect(localePath(locale, `/login?next=${encodeURIComponent(next)}`));
  }

  if (!context.active) {
    redirect(localePath(locale, '/onboarding'));
  }

  const organizations: ShellOrganization[] = context.memberships.flatMap((entry) => {
    if (!isRole(entry.membership.role)) {
      return [];
    }

    return [
      {
        id: entry.organization.id,
        name:
          locale === 'ar' && entry.organization.name_ar
            ? entry.organization.name_ar
            : entry.organization.name,
        role: entry.membership.role,
      },
    ];
  });

  const metadataName = context.user.user_metadata['full_name'];
  const user: ShellUser = {
    name:
      context.profile?.full_name ??
      (typeof metadataName === 'string' && metadataName.trim() ? metadataName : null) ??
      context.user.email ??
      '',
    email: context.user.email ?? '',
    avatarUrl: context.profile?.avatar_url ?? null,
  };

  return (
    <AppShell
      organizations={organizations}
      activeOrganizationId={context.active.organization.id}
      user={user}
    >
      {children}
    </AppShell>
  );
}
