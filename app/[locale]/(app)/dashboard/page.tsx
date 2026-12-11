import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import {
  ArrowRight,
  BookOpen,
  Building2,
  CalendarClock,
  CalendarRange,
  CheckCircle2,
  Circle,
  Database,
  DoorOpen,
  ShieldAlert,
  Sparkles,
  Stethoscope,
  Users,
  UsersRound,
} from 'lucide-react';
import { Badge, type BadgeProps } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/empty-state';
import { OrgBrand } from '@/components/org-brand';
import { RetryButton } from '@/components/retry-button';
import { SupabaseNotice } from '@/components/supabase-notice';
import { Link } from '@/i18n/navigation';
import { requireSession } from '@/lib/auth/session';
import { canInviteMembers } from '@/lib/permissions';
import { env } from '@/lib/env';
import { getDashboardData } from '@/lib/supabase/queries/dashboard';
import { localePath } from '@/lib/locale';
import { formatDate } from '@/lib/utils';
import type { Schedule } from '@/types/database';

type StepKey = 'organization' | 'team' | 'data' | 'schedule' | 'publish';

const statusVariant: Record<Schedule['status'], BadgeProps['variant']> = {
  draft: 'secondary',
  published: 'success',
  archived: 'outline',
};

const statusKey: Record<
  Schedule['status'],
  'draft' | 'published' | 'archived'
> = {
  draft: 'draft',
  published: 'published',
  archived: 'archived',
};

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'Dashboard' });
  return { title: t('greeting') };
}

export default async function DashboardPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('Dashboard');
  const common = await getTranslations('Common');
  const roles = await getTranslations('Roles');

  if (!env.isSupabaseConfigured) {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <SupabaseNotice />
        <EmptyState
          icon={Database}
          title={t('unconfigured.title')}
          description={t('unconfigured.description')}
        />
      </div>
    );
  }

  const context = await requireSession(locale);

  if (!context.active || !context.role) {
    redirect(localePath(locale, '/onboarding'));
  }

  const active = context.active;
  const role = context.role;
  const result = await getDashboardData(active.organization.id);

  if (result.status === 'error') {
    return (
      <div className="surface mx-auto flex max-w-xl flex-col items-center gap-4 px-6 py-12 text-center">
        <div className="flex size-12 items-center justify-center rounded-xl bg-destructive/10 text-destructive">
          <ShieldAlert className="size-6" />
        </div>
        <div className="space-y-1.5">
          <h1 className="text-xl font-semibold">{t('errorTitle')}</h1>
          <p className="text-sm text-muted-foreground">{t('loadError')}</p>
        </div>
        <RetryButton label={common('retry')} />
      </div>
    );
  }

  const { counts, latestSchedules } = result.data;
  const orgName =
    locale === 'ar' && active.organization.name_ar
      ? active.organization.name_ar
      : active.organization.name;
  const metadataName = context.user.user_metadata['full_name'];
  const displayName =
    context.profile?.full_name ??
    (typeof metadataName === 'string' ? metadataName : '');
  const dataComplete =
    counts.buildings > 0 &&
    counts.rooms > 0 &&
    counts.doctors > 0 &&
    counts.groups > 0 &&
    counts.courses > 0 &&
    counts.sessions > 0;

  const steps: Array<{
    key: StepKey;
    complete: boolean;
    href?: string;
    actionKey?: 'organization' | 'team' | 'data' | 'schedule' | 'publish';
  }> = [
    {
      key: 'organization',
      complete: true,
      href: '/settings?tab=organization',
      actionKey: 'organization',
    },
    {
      key: 'team',
      complete: counts.memberships > 1,
      href: '/settings?tab=members',
      actionKey: 'team',
    },
    { key: 'data', complete: dataComplete, href: '/data', actionKey: 'data' },
    { key: 'schedule', complete: counts.schedules > 0, href: '/generate', actionKey: 'schedule' },
    { key: 'publish', complete: counts.publishedSchedules > 0, href: '/schedules', actionKey: 'publish' },
  ];
  const completed = steps.filter((step) => step.complete).length;
  const progress = Math.round((completed / steps.length) * 100);

  const stats = [
    { key: 'members', value: counts.memberships, icon: Users },
    { key: 'doctors', value: counts.doctors, icon: Stethoscope },
    { key: 'rooms', value: counts.rooms, icon: DoorOpen },
    { key: 'buildings', value: counts.buildings, icon: Building2 },
    { key: 'groups', value: counts.groups, icon: UsersRound },
    { key: 'courses', value: counts.courses, icon: BookOpen },
    { key: 'sessions', value: counts.sessions, icon: CalendarClock },
    { key: 'schedules', value: counts.schedules, icon: CalendarRange },
  ] as const;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1.5">
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
            {displayName ? t('welcome', { name: displayName }) : t('welcomeNoName')}
          </h1>
          <p className="text-sm text-muted-foreground">
            {t('subtitle', { organization: orgName })}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-xl border bg-card px-2.5 py-1.5 shadow-sm">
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
          <Badge variant="secondary" className="gap-1.5">
            <ShieldAlert className="size-3.5" />
            {roles(role)}
          </Badge>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader className="flex-row items-start justify-between gap-4 space-y-0">
            <div className="space-y-1">
              <CardTitle>{t('setupTitle')}</CardTitle>
              <CardDescription>{t('setupDescription')}</CardDescription>
            </div>
            <Badge variant={completed === steps.length ? 'success' : 'secondary'}>
              {t('setupProgress', { completed, total: steps.length })}
            </Badge>
          </CardHeader>
          <CardContent className="space-y-5">
            <div
              className="h-2 overflow-hidden rounded-full bg-muted"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progress}
              aria-label={t('setupProgress', { completed, total: steps.length })}
            >
              <div
                className="h-full rounded-full bg-gradient-to-r from-primary to-gold-500 transition-[inline-size] duration-500"
                style={{ inlineSize: `${progress}%` }}
              />
            </div>

            <ol className="space-y-2">
              {steps.map((step) => (
                <li
                  key={step.key}
                  className="flex flex-col gap-2 rounded-lg border border-border/60 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex items-start gap-2.5">
                    {step.complete ? (
                      <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-success" />
                    ) : (
                      <Circle className="mt-0.5 size-5 shrink-0 text-muted-foreground/60" />
                    )}
                    <div>
                      <p className="text-sm font-medium">{t(`steps.${step.key}.title`)}</p>
                      <p className="text-xs text-muted-foreground">
                        {t(`steps.${step.key}.description`)}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2 ps-7 sm:ps-0">
                    <Badge variant={step.complete ? 'success' : 'outline'}>
                      {step.complete
                        ? t('stepStatus.complete')
                        : t('stepStatus.incomplete')}
                    </Badge>
                    {step.href && step.actionKey ? (
                      <Button variant="ghost" size="sm" asChild>
                        <Link href={step.href}>
                          {t(`stepActions.${step.actionKey}`)}
                          <ArrowRight className="size-3.5 rtl:rotate-180" />
                        </Link>
                      </Button>
                    ) : !step.complete ? (
                      <span className="text-xs text-muted-foreground">
                        {common('notStarted')}
                      </span>
                    ) : null}
                  </div>
                </li>
              ))}
            </ol>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t('quickActions.title')}</CardTitle>
            <CardDescription>{t('quickActions.description')}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {canInviteMembers(role) ? (
              <Link
                href="/settings?tab=members"
                className="group flex items-start gap-3 rounded-lg border p-3 transition-colors hover:border-primary/40 hover:bg-primary/5"
              >
                <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <UsersRound className="size-4" />
                </span>
                <span className="min-w-0">
                  <span className="flex items-center gap-1.5 text-sm font-medium">
                    {t('quickActions.invite')}
                    <ArrowRight className="size-3.5 text-muted-foreground transition-transform group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5" />
                  </span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    {t('quickActions.inviteDescription')}
                  </span>
                </span>
              </Link>
            ) : null}
            <Link
              href="/settings"
              className="group flex items-start gap-3 rounded-lg border p-3 transition-colors hover:border-primary/40 hover:bg-primary/5"
            >
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                <Sparkles className="size-4" />
              </span>
              <span className="min-w-0">
                <span className="flex items-center gap-1.5 text-sm font-medium">
                  {t('quickActions.settings')}
                  <ArrowRight className="size-3.5 text-muted-foreground transition-transform group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5" />
                </span>
                <span className="mt-0.5 block text-xs text-muted-foreground">
                  {t('quickActions.settingsDescription')}
                </span>
              </span>
            </Link>
          </CardContent>
        </Card>
      </div>

      <section className="space-y-3">
        <div>
          <h2 className="text-base font-semibold">{t('stats.title')}</h2>
          <p className="text-sm text-muted-foreground">{t('stats.description')}</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {stats.map((stat) => {
            const Icon = stat.icon;

            return (
              <Card key={stat.key} className="h-full">
                {/* Plain div (not CardContent, whose pt-0 would clip the top):
                    content is centered both ways with even padding inside a
                    fixed minimum height, so nothing touches an edge. */}
                <div className="flex h-full min-h-32 flex-col items-center justify-center gap-2.5 p-5 text-center">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-teal-50 text-teal-700 dark:bg-teal-900/50 dark:text-teal-200">
                    <Icon className="size-4" aria-hidden />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-2xl font-bold leading-none tabular-nums text-gold-800 dark:text-gold-300">
                      {stat.value.toLocaleString(locale)}
                    </span>
                    <span className="mt-1.5 block truncate text-xs text-muted-foreground">
                      {t(`stats.${stat.key}`)}
                    </span>
                  </span>
                </div>
              </Card>
            );
          })}
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>{t('latestSchedules.title')}</CardTitle>
            <CardDescription>{t('latestSchedules.description')}</CardDescription>
          </CardHeader>
          <CardContent>
            {latestSchedules.length === 0 ? (
              <EmptyState
                icon={CalendarRange}
                illustration="calendar"
                title={t('latestSchedules.emptyTitle')}
                description={t('latestSchedules.emptyDescription')}
              />
            ) : (
              <ul className="divide-y">
                {latestSchedules.map((schedule) => (
                  <li
                    key={schedule.id}
                    className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <Link
                        href={`/schedules/${schedule.id}`}
                        className="block truncate text-sm font-medium hover:text-primary hover:underline"
                        dir="auto"
                      >
                        {schedule.name}
                      </Link>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {t(`latestSchedules.modes.${schedule.mode}`)} ·{' '}
                        {formatDate(schedule.created_at, locale, { dateStyle: 'medium' })}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <Badge variant="outline">
                        {t('latestSchedules.version', { version: schedule.version })}
                      </Badge>
                      <Badge variant={statusVariant[schedule.status]}>
                        {t(`latestSchedules.${statusKey[schedule.status]}`)}
                      </Badge>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t('conflictHealth.title')}</CardTitle>
            <CardDescription>{t('conflictHealth.description')}</CardDescription>
          </CardHeader>
          <CardContent>
            <EmptyState
              icon={ShieldAlert}
              illustration="graph"
              title={t('conflictHealth.emptyTitle')}
              description={t('conflictHealth.emptyDescription')}
              className="border-0 bg-muted/30 py-8"
            />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
