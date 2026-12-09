import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import {
  ArrowRight,
  BookOpen,
  Building2,
  CalendarClock,
  CalendarOff,
  CalendarX2,
  ClipboardList,
  Database,
  DoorOpen,
  FileSpreadsheet,
  Sparkles,
  Stethoscope,
  Users,
  UsersRound,
  type LucideIcon,
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/empty-state';
import { SupabaseNotice } from '@/components/supabase-notice';
import { SeedDemoButton } from '@/components/data/seed-demo-button';
import { Link } from '@/i18n/navigation';
import { requireSession } from '@/lib/auth/session';
import { env } from '@/lib/env';
import { canEditData } from '@/lib/permissions';
import { getEntityCounts } from '@/lib/supabase/queries/data';
import { localePath } from '@/lib/locale';
import { DATA_ENTITIES, type DataEntity } from '@/lib/data/types';

const entityIcons: Record<DataEntity, LucideIcon> = {
  buildings: Building2,
  rooms: DoorOpen,
  doctors: Stethoscope,
  student_groups: UsersRound,
  students: Users,
  courses: BookOpen,
  sessions: CalendarClock,
  enrollments: ClipboardList,
  doctor_unavailability: CalendarX2,
  room_unavailability: CalendarOff,
};

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'Data' });
  return { title: t('title') };
}

export default async function DataOverviewPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('Data');

  if (!env.isSupabaseConfigured) {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <SupabaseNotice />
        <EmptyState icon={Database} title={t('title')} description={t('loadError')} />
      </div>
    );
  }

  const context = await requireSession(locale, { returnPath: '/data' });

  if (!context.active || !context.role) {
    redirect(localePath(locale, '/onboarding'));
  }

  const counts = await getEntityCounts(context.active.organization.id, [...DATA_ENTITIES]);
  const canEdit = canEditData(context.role);

  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{t('title')}</h1>
        <p className="text-sm text-muted-foreground">{t('description')}</p>
      </div>

      <section className="space-y-3">
        <div>
          <h2 className="text-base font-semibold">{t('overview.entitiesTitle')}</h2>
          <p className="text-sm text-muted-foreground">{t('overview.entitiesDescription')}</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {DATA_ENTITIES.map((entity) => {
            const Icon = entityIcons[entity];
            return (
              <Link
                key={entity}
                href={`/data/${entity}`}
                className="group rounded-xl border bg-background p-4 transition-colors hover:border-primary/40 hover:bg-primary/5"
              >
                <div className="flex items-start justify-between gap-3">
                  <span className="flex size-10 items-center justify-center rounded-lg bg-muted text-muted-foreground group-hover:bg-primary/10 group-hover:text-primary">
                    <Icon className="size-5" />
                  </span>
                  <span className="text-xs font-medium tabular-nums text-muted-foreground">
                    {t('overview.records', { count: counts[entity] ?? 0 })}
                  </span>
                </div>
                <p className="mt-3 flex items-center gap-1.5 font-semibold">
                  {t(`entities.${entity}.title`)}
                  <ArrowRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5" />
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {t(`entities.${entity}.description`)}
                </p>
              </Link>
            );
          })}
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <FileSpreadsheet className="size-5 text-primary" />
              {t('overview.importTitle')}
            </CardTitle>
            <CardDescription>{t('overview.importDescription')}</CardDescription>
          </CardHeader>
          <CardContent>
            <Link
              href="/data/import"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
            >
              {t('overview.importAction')}
              <ArrowRight className="size-4 rtl:rotate-180" />
            </Link>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Sparkles className="size-5 text-primary" />
              {t('overview.seedTitle')}
            </CardTitle>
            <CardDescription>{t('overview.seedDescription')}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex flex-wrap gap-3">
              <SeedDemoButton canEdit={canEdit} />
              <SeedDemoButton canEdit={canEdit} variant="exam" />
            </div>
            <p className="text-xs text-muted-foreground">{t('overview.seedWarning')}</p>
            <p className="text-xs text-muted-foreground">{t('overview.seedExamWarning')}</p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
