import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import {
  Building2,
  Database,
  Languages,
  Lock,
  Palette,
  ShieldCheck,
  UserRound,
  UsersRound,
} from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { EmptyState } from '@/components/empty-state';
import { OrgBrand } from '@/components/org-brand';
import { SupabaseNotice } from '@/components/supabase-notice';
import { AppearanceSettings } from '@/components/settings/appearance-settings';
import { LanguageSettings } from '@/components/settings/language-settings';
import { MembersPanel } from '@/components/settings/members-panel';
import { OrganizationForm } from '@/components/settings/organization-form';
import { ProfileForm } from '@/components/settings/profile-form';
import { requireSession } from '@/lib/auth/session';
import { env } from '@/lib/env';
import { isLocale, localePath } from '@/lib/locale';
import {
  canInviteMembers,
  canManageMembers,
  canManageOrganization,
} from '@/lib/permissions';
import { getMembersData } from '@/lib/supabase/queries/members';

const tabValues = ['profile', 'organization', 'members', 'language', 'appearance'] as const;
type SettingsTab = (typeof tabValues)[number];

function resolveTab(value: string | undefined): SettingsTab {
  return tabValues.find((tab) => tab === value) ?? 'profile';
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'Settings' });
  return { title: t('title') };
}

export default async function SettingsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const { locale } = await params;
  const { tab: tabParam } = await searchParams;
  setRequestLocale(locale);
  const t = await getTranslations('Settings');
  const common = await getTranslations('Common');
  const roles = await getTranslations('Roles');
  const organizationText = await getTranslations('Settings.organization');

  if (!env.isSupabaseConfigured) {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{t('title')}</h1>
        <SupabaseNotice />
        <EmptyState icon={Database} title={t('unconfigured')} />
      </div>
    );
  }

  const context = await requireSession(locale);

  if (!context.active || !context.role) {
    redirect(localePath(locale, '/onboarding'));
  }

  const active = context.active;
  const role = context.role;
  const canManageOrg = canManageOrganization(role);
  const canInvite = canInviteMembers(role);
  const canManageTeam = canManageMembers(role);
  const membersResult = await getMembersData(active.organization.id, canInvite);
  const members = membersResult.status === 'ok' ? membersResult.data.members : [];
  const invitations = membersResult.status === 'ok' ? membersResult.data.invitations : [];
  const metadataName = context.user.user_metadata['full_name'];
  const displayName =
    context.profile?.full_name ??
    (typeof metadataName === 'string' ? metadataName : '');
  const organizationLocale = isLocale(active.organization.primary_locale)
    ? active.organization.primary_locale
    : 'en';

  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{t('title')}</h1>
        <p className="text-sm text-muted-foreground">{t('description')}</p>
      </div>

      <Tabs defaultValue={resolveTab(tabParam)} className="space-y-6">
        <TabsList className="h-auto w-full flex-wrap justify-start gap-1 bg-muted/60 p-1">
          <TabsTrigger value="profile" className="gap-1.5">
            <UserRound className="size-4" />
            {t('tabs.profile')}
          </TabsTrigger>
          <TabsTrigger value="organization" className="gap-1.5">
            <Building2 className="size-4" />
            {t('tabs.organization')}
          </TabsTrigger>
          <TabsTrigger value="members" className="gap-1.5">
            <UsersRound className="size-4" />
            {t('tabs.members')}
          </TabsTrigger>
          <TabsTrigger value="language" className="gap-1.5">
            <Languages className="size-4" />
            {t('tabs.language')}
          </TabsTrigger>
          <TabsTrigger value="appearance" className="gap-1.5">
            <Palette className="size-4" />
            {t('tabs.appearance')}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="profile">
          <Card>
            <CardHeader>
              <CardTitle>{t('profile.title')}</CardTitle>
              <CardDescription>{t('profile.description')}</CardDescription>
            </CardHeader>
            <CardContent>
              <ProfileForm
                fullName={displayName}
                email={context.user.email ?? ''}
                role={role}
              />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="organization">
          <Card>
            <CardHeader className="flex-row items-start justify-between gap-3 space-y-0">
              <div className="space-y-1">
                <CardTitle>{t('organization.title')}</CardTitle>
                <CardDescription>{t('organization.description')}</CardDescription>
              </div>
              <span className="shrink-0 rounded-xl border bg-muted/30 px-2.5 py-1.5">
                <OrgBrand
                  organization={{
                    name: active.organization.name,
                    nameAr: active.organization.name_ar,
                    logoUrl: active.organization.logo_url,
                  }}
                  locale={locale}
                  size="sm"
                />
              </span>
            </CardHeader>
            <CardContent>
              {canManageOrg ? (
                <OrganizationForm organization={active.organization} />
              ) : (
                <div className="max-w-xl space-y-4">
                  <Alert variant="info">
                    <Lock />
                    <AlertDescription>{t('organization.adminOnly')}</AlertDescription>
                  </Alert>
                  <dl className="divide-y rounded-lg border text-sm">
                    <div className="flex items-center justify-between gap-4 px-4 py-3">
                      <dt className="text-muted-foreground">
                        {organizationText('name')}
                      </dt>
                      <dd>
                        <OrgBrand
                          organization={{
                            name: active.organization.name,
                            nameAr: active.organization.name_ar,
                            logoUrl: active.organization.logo_url,
                          }}
                          locale={locale}
                          size="sm"
                        />
                      </dd>
                    </div>
                    {active.organization.name_ar ? (
                      <div className="flex items-center justify-between gap-4 px-4 py-3">
                        <dt className="text-muted-foreground">
                          {organizationText('nameAr')}
                        </dt>
                        <dd className="font-medium" dir="rtl">
                          {active.organization.name_ar}
                        </dd>
                      </div>
                    ) : null}
                    <div className="flex items-center justify-between gap-4 px-4 py-3">
                      <dt className="text-muted-foreground">
                        {organizationText('slug')}
                      </dt>
                      <dd className="font-mono text-xs" dir="ltr">
                        {active.organization.slug}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-4 px-4 py-3">
                      <dt className="text-muted-foreground">
                        {organizationText('locale')}
                      </dt>
                      <dd>
                        <Badge variant="secondary">
                          {organizationLocale === 'ar'
                            ? common('arabic')
                            : common('english')}
                        </Badge>
                      </dd>
                    </div>
                  </dl>
                  <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <ShieldCheck className="size-3.5" />
                    {roles(role)}
                  </p>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="members">
          <MembersPanel
            members={members}
            invitations={invitations}
            currentUserId={context.user.id}
            role={role}
            canInvite={canInvite}
            canManage={canManageTeam}
            loadError={membersResult.status === 'error'}
          />
        </TabsContent>

        <TabsContent value="language">
          <Card>
            <CardHeader>
              <CardTitle>{t('language.title')}</CardTitle>
              <CardDescription>{t('language.description')}</CardDescription>
            </CardHeader>
            <CardContent>
              <LanguageSettings />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="appearance">
          <Card>
            <CardHeader>
              <CardTitle>{t('appearance.title')}</CardTitle>
              <CardDescription>{t('appearance.description')}</CardDescription>
            </CardHeader>
            <CardContent>
              <AppearanceSettings />
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
