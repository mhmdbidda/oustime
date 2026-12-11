import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { z } from 'zod';
import { CalendarRange, ShieldAlert } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/empty-state';
import { RetryButton } from '@/components/retry-button';
import { SupabaseNotice } from '@/components/supabase-notice';
import { Link } from '@/i18n/navigation';
import { requireSession } from '@/lib/auth/session';
import { env } from '@/lib/env';
import { getGenerationSource } from '@/lib/supabase/queries/generation';
import { getScheduleSnapshots } from '@/lib/supabase/queries/schedule-editor';
import { examDateIso } from '@/lib/schedule/views';
import { changedDiffRows, diffSchedules, type ScheduleDiffKind } from '@/lib/schedule/diff';
import { localePath } from '@/lib/locale';
import type { Locale } from '@/i18n/routing';
import type { Schedule } from '@/types/database';

const querySchema = z.object({
  from: z.string().uuid(),
  to: z.string().uuid(),
});

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'Versions' });
  return { title: t('compareTitle') };
}

function localizedName(
  locale: Locale,
  name: string | null | undefined,
  nameAr: string | null | undefined,
): string {
  if (locale === 'ar' && nameAr) return nameAr;
  return name ?? '';
}

function dayLabel(
  locale: Locale,
  mode: Schedule['mode'],
  examStartDate: string | null,
  day: number,
  weekdayName: (day: number) => string,
): string {
  if (mode === 'exam') {
    if (!examStartDate) return String(day);
    const iso = examDateIso(examStartDate, day);
    return iso
      ? new Intl.DateTimeFormat(locale, { weekday: 'short', month: 'short', day: 'numeric' }).format(
          new Date(`${iso}T00:00:00Z`),
        )
      : String(day);
  }
  return weekdayName(day);
}

const diffVariant: Record<ScheduleDiffKind, 'default' | 'secondary' | 'outline' | 'destructive' | 'success'> = {
  added: 'success',
  removed: 'destructive',
  moved: 'default',
  room_changed: 'secondary',
  lock_changed: 'outline',
  unchanged: 'outline',
};

export default async function ScheduleComparePage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; id: string }>;
  searchParams: Promise<{ from?: string; to?: string }>;
}) {
  const { locale, id } = await params;
  const query = await searchParams;
  setRequestLocale(locale);
  const t = await getTranslations('Versions');
  const schedulesT = await getTranslations('Schedules');
  const daysT = await getTranslations('Days');
  const common = await getTranslations('Common');

  if (!env.isSupabaseConfigured) {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <SupabaseNotice />
        <EmptyState icon={CalendarRange} title={t('compareTitle')} description={t('loadError')} />
      </div>
    );
  }

  const context = await requireSession(locale, {
    returnPath: `/schedules/${id}/versions`,
  });
  if (!context.active || !context.role) {
    redirect(localePath(locale, '/onboarding'));
  }

  const parsed = querySchema.safeParse(query);
  if (!parsed.success) {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <EmptyState
          icon={CalendarRange}
          title={t('invalidCompareTitle')}
          description={t('invalidCompareDescription')}
          action={
            <Button variant="outline" asChild>
              <Link href={`/schedules/${id}/versions`}>{t('backToVersions')}</Link>
            </Button>
          }
        />
      </div>
    );
  }

  const [snapshotResult, source] = await Promise.all([
    getScheduleSnapshots(context.active.organization.id, [parsed.data.from, parsed.data.to]),
    getGenerationSource(context.active.organization.id),
  ]);

  if (snapshotResult.status === 'error' || source.status === 'error') {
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
        <Button variant="outline" asChild>
          <Link href={`/schedules/${id}/versions`}>{t('backToVersions')}</Link>
        </Button>
      </div>
    );
  }

  const before = snapshotResult.schedules.find((schedule) => schedule.id === parsed.data.from);
  const after = snapshotResult.schedules.find((schedule) => schedule.id === parsed.data.to);
  if (!before || !after) {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <EmptyState
          icon={CalendarRange}
          title={schedulesT('notFoundTitle')}
          description={schedulesT('notFoundDescription')}
          action={
            <Button variant="outline" asChild>
              <Link href={`/schedules/${id}/versions`}>{t('backToVersions')}</Link>
            </Button>
          }
        />
      </div>
    );
  }

  const diff = diffSchedules(
    snapshotResult.entries[before.id] ?? [],
    snapshotResult.entries[after.id] ?? [],
  );
  const changed = changedDiffRows(diff);
  const mode = after.mode;

  const courseById = new Map(source.source.courses.map((course) => [course.id, course]));
  const roomById = new Map(source.source.rooms.map((room) => [room.id, room]));
  const sessionById = new Map(source.source.sessions.map((session) => [session.id, session]));
  const weekdayKeys = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;
  const examStartDate = source.source.examConfig?.start_date ?? null;

  function sessionLabel(sessionId: string): string {
    const session = sessionById.get(sessionId);
    const course = session ? courseById.get(session.course_id) : undefined;
    return course
      ? `${course.code} · ${localizedName(locale as Locale, course.name, course.name_ar)}`
      : sessionId;
  }

  function roomLabel(roomId: string | null): string {
    if (!roomId) return '—';
    const room = roomById.get(roomId);
    return room ? `${room.code} · ${localizedName(locale as Locale, room.name, room.name_ar)}` : roomId;
  }

  function slotLabel(entry: { day: number; period: number } | null): string {
    if (!entry) return '—';
    const day = dayLabel(
      locale as Locale,
      mode,
      examStartDate,
      entry.day,
      (value) => daysT(weekdayKeys[value] ?? 'sun'),
    );
    return `${day} · ${schedulesT('periodLabel', { period: entry.period + 1 })}`;
  }

  return (
    <div className="space-y-5">
      <Button variant="ghost" size="sm" className="-ms-2" asChild>
        <Link href={`/schedules/${id}/versions`}>{t('backToVersions')}</Link>
      </Button>
      <div className="space-y-1.5">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{t('diffTitle')}</h1>
        <p className="text-sm text-muted-foreground">
          {t('diffSubtitle', { from: before.version, to: after.version })}
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        <Badge variant="success">{t('summary.added', { count: diff.summary.added })}</Badge>
        <Badge variant="destructive">{t('summary.removed', { count: diff.summary.removed })}</Badge>
        <Badge variant="gold">{t('summary.moved', { count: diff.summary.moved })}</Badge>
        <Badge variant="secondary">
          {t('summary.roomChanged', { count: diff.summary.roomChanged })}
        </Badge>
        <Badge variant="outline">
          {t('summary.lockChanged', { count: diff.summary.lockChanged })}
        </Badge>
        <Badge variant="outline">{t('summary.unchanged', { count: diff.summary.unchanged })}</Badge>
      </div>

      {changed.length === 0 ? (
        <EmptyState
          icon={CalendarRange}
          illustration="check"
          title={t('noDiffTitle')}
          description={t('noDiffDescription')}
        />
      ) : (
        <div className="max-h-[calc(100dvh-16rem)] min-w-0 overflow-auto contain-paint rounded-2xl border bg-background shadow-soft">
          <table className="w-full min-w-[720px] border-collapse text-sm tabular-nums">
            <thead className="sticky top-0 z-10 bg-teal-50 dark:bg-teal-950">
              <tr>
                <th className="border-b px-3 py-2 text-start font-medium">#</th>
                <th className="border-b px-3 py-2 text-start font-medium">{t('columns.session')}</th>
                <th className="border-b px-3 py-2 text-start font-medium">{t('columns.change')}</th>
                <th className="border-b px-3 py-2 text-start font-medium">
                  {t('columns.before', { version: before.version })}
                </th>
                <th className="border-b px-3 py-2 text-start font-medium">
                  {t('columns.after', { version: after.version })}
                </th>
                <th className="border-b px-3 py-2 text-start font-medium">{t('columns.lock')}</th>
              </tr>
            </thead>
            <tbody>
              {changed.map((row, index) => (
                <tr key={row.sessionId} className="align-top">
                  <td className="border-b px-3 py-2 text-xs text-muted-foreground tabular-nums">
                    {index + 1}
                  </td>
                  <td className="border-b px-3 py-2" dir="auto">
                    {sessionLabel(row.sessionId)}
                  </td>
                  <td className="border-b px-3 py-2">
                    <Badge variant={diffVariant[row.kind]}>{t(`kinds.${row.kind}`)}</Badge>
                  </td>
                  <td className="border-b px-3 py-2 text-xs" dir="auto">
                    <p>{slotLabel(row.before)}</p>
                    {row.before ? (
                      <p className="text-muted-foreground">{roomLabel(row.before.roomId)}</p>
                    ) : null}
                  </td>
                  <td className="border-b px-3 py-2 text-xs" dir="auto">
                    <p>{slotLabel(row.after)}</p>
                    {row.after ? (
                      <p className="text-muted-foreground">{roomLabel(row.after.roomId)}</p>
                    ) : null}
                  </td>
                  <td className="border-b px-3 py-2 text-xs">
                    {row.before?.locked ? t('locked') : t('unlocked')}
                    {row.lockChanged ? ` → ${row.after?.locked ? t('locked') : t('unlocked')}` : ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
