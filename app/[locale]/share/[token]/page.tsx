import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { CalendarRange, Globe2, ShieldAlert } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/empty-state';
import { Logo } from '@/components/logo';
import { OrgBrand } from '@/components/org-brand';
import { PrintButton } from '@/components/print-button';
import { ScheduleGrid } from '@/components/schedule/schedule-grid';
import { getPublicSchedule, type PublicSchedule } from '@/lib/supabase/queries/public-schedule';
import { examDateIso, type ScheduleViewEntry } from '@/lib/schedule/views';
import { formatDate } from '@/lib/utils';
import type { SessionKind } from '@/lib/scheduler/types';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; token: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'PublicSchedule' });
  return { title: t('title'), robots: { index: false, follow: false } };
}

function formatMinutes(totalMinutes: number): string {
  const hours = Math.floor(totalMinutes / 60) % 24;
  const minutes = totalMinutes % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

function parseStartMinutes(dayStartTime: string | null): number {
  if (!dayStartTime) return 8 * 60;
  const match = /^(\d{1,2}):(\d{2})/.exec(dayStartTime);
  if (!match) return 8 * 60;
  return Number(match[1]) * 60 + Number(match[2]);
}

export default async function PublicSchedulePage({
  params,
}: {
  params: Promise<{ locale: string; token: string }>;
}) {
  const { locale, token } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('PublicSchedule');
  const exportsT = await getTranslations('Exports');
  const schedulesT = await getTranslations('Schedules');
  const daysT = await getTranslations('Days');
  const common = await getTranslations('Common');

  const result = await getPublicSchedule(token);

  if (result.status === 'not_found' || result.status === 'error') {
    return (
      <main className="mx-auto flex min-h-dvh max-w-2xl flex-col items-center justify-center gap-5 px-4 py-12 text-center">
        <Logo label={common('home')} />
        {result.status === 'error' ? (
          <ShieldAlert className="size-8 text-destructive" />
        ) : (
          <Globe2 className="size-8 text-muted-foreground" />
        )}
        <div className="space-y-1.5">
          <h1 className="text-xl font-semibold">
            {result.status === 'error' ? t('errorTitle') : t('notFoundTitle')}
          </h1>
          <p className="text-sm text-muted-foreground">
            {result.status === 'error' ? t('loadError') : t('notFoundDescription')}
          </p>
        </div>
      </main>
    );
  }

  const data: PublicSchedule = result.data;
  const localized = (value: string, arabic: string | null) =>
    locale === 'ar' && arabic ? arabic : value;

  const entries: ScheduleViewEntry[] = data.entries.map((entry) => ({
    sessionId: entry.session_id,
    day: entry.day,
    period: entry.period,
    durationPeriods: entry.duration_periods,
    kind: entry.kind,
    courseCode: entry.course_code,
    courseName: localized(entry.course_name, entry.course_name_ar),
    doctorId: null,
    doctorName: entry.doctor_name
      ? localized(entry.doctor_name, entry.doctor_name_ar)
      : '',
    roomId: entry.room_id,
    roomLabel: entry.room_code
      ? `${entry.room_code} · ${localized(entry.room_name ?? '', entry.room_name_ar)}`
      : '',
    buildingId: null,
    buildingLabel: entry.building_name
      ? localized(entry.building_name, entry.building_name_ar)
      : '',
    groupIds: [],
    groupsLabel: entry.groups
      .map((group) => `${group.code} · ${localized(group.name, group.name_ar)}`)
      .join(', '),
  }));

  const isExam = data.schedule.mode === 'exam';
  const examStartDate = data.exam_config?.start_date ?? null;
  let days: number[];
  let periodsPerDay: number;

  if (isExam) {
    const span = Math.max(
      0,
      ...entries.map((entry) => entry.day),
      ...data.unscheduled.flatMap(() => []),
    );
    let maxOffset = span;
    if (examStartDate && data.exam_config?.end_date) {
      const startMs = Date.parse(`${examStartDate}T00:00:00Z`);
      const endMs = Date.parse(`${data.exam_config.end_date}T00:00:00Z`);
      const diff = Math.round((endMs - startMs) / (24 * 60 * 60 * 1000));
      if (Number.isFinite(diff) && diff >= 0) maxOffset = Math.max(diff, span);
    }
    days = Array.from({ length: maxOffset + 1 }, (_, index) => index);
    periodsPerDay = data.exam_config?.slots_per_day ?? 2;
  } else {
    const configured = data.time_config?.days?.filter((day) => day >= 0 && day <= 6) ?? [];
    const observed = [...new Set(entries.map((entry) => entry.day))].sort((a, b) => a - b);
    days = configured.length > 0 ? [...new Set(configured)] : observed.length > 0 ? observed : [0, 1, 2, 3, 4];
    periodsPerDay =
      data.time_config?.periods_per_day ??
      Math.max(1, ...entries.map((entry) => entry.period + 1));
  }

  const weekdayKeys = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;
  const dayLabels: Record<number, string> = {};
  for (const day of days) {
    if (isExam && examStartDate) {
      const iso = examDateIso(examStartDate, day);
      dayLabels[day] = iso
        ? new Intl.DateTimeFormat(locale, {
            weekday: 'short',
            month: 'short',
            day: 'numeric',
          }).format(new Date(`${iso}T00:00:00Z`))
        : String(day);
    } else if (isExam) {
      dayLabels[day] = String(day);
    } else {
      dayLabels[day] = daysT(weekdayKeys[day] ?? 'sun');
    }
  }

  const startMinutes = parseStartMinutes(data.time_config?.day_start_time ?? null);
  const periodLength = data.time_config?.period_length_minutes ?? 50;
  const periodLabels = Array.from({ length: periodsPerDay }, (_, period) => {
    if (!isExam && data.time_config?.day_start_time) {
      const from = formatMinutes(startMinutes + period * periodLength);
      const to = formatMinutes(startMinutes + (period + 1) * periodLength);
      return `${from}–${to}`;
    }
    return schedulesT('slotLabel', { period: period + 1 });
  });

  const kindLabels = Object.fromEntries(
    (['lecture', 'lab', 'section', 'exam'] as SessionKind[]).map((kind) => [
      kind,
      schedulesT(`kinds.${kind}`),
    ]),
  ) as Record<SessionKind, string>;

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-6xl flex-col gap-5 px-4 py-8 sm:px-6 print:max-w-none print:py-0">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-2.5">
          <OrgBrand
            organization={{
              name: data.organization.name,
              nameAr: data.organization.name_ar,
              logoUrl: data.organization.logo_url ?? null,
            }}
            locale={locale}
            size="lg"
          />
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl" dir="auto">
            {data.schedule.name}
          </h1>
          <p className="text-sm text-muted-foreground" dir="auto">
            {schedulesT(`modes.${data.schedule.mode}`)}
            {' · '}
            {schedulesT('version', { version: data.schedule.version })}
            {data.schedule.published_at
              ? ` · ${t('publishedOn', {
                  date: formatDate(data.schedule.published_at, locale, { dateStyle: 'medium' }),
                })}`
              : ''}
          </p>
        </div>
        <div className="flex items-center gap-2 print:hidden">
          <PrintButton label={exportsT('print')} />
          <Badge variant="success">{t('readOnly')}</Badge>
        </div>
      </div>

      {entries.length === 0 ? (
        <EmptyState icon={CalendarRange} title={t('emptyTitle')} description={t('emptyDescription')} />
      ) : (
        <ScheduleGrid
          entries={entries}
          days={days}
          dayLabels={dayLabels}
          periodsPerDay={periodsPerDay}
          periodLabels={periodLabels}
          view="group"
          kindLabels={kindLabels}
        />
      )}

      {data.unscheduled.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>{t('unscheduledTitle')}</CardTitle>
            <CardDescription>{t('unscheduledDescription')}</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="divide-y">
              {data.unscheduled.map((entry) => (
                <li key={entry.session_id} className="space-y-1 py-2 first:pt-0 last:pb-0">
                  <p className="text-sm font-medium" dir="auto">
                    {entry.course_code} · {localized(entry.course_name, entry.course_name_ar)}
                  </p>
                  <div className="flex flex-wrap gap-1">
                    {entry.reasons.map((reason) => {
                      const key = `reasons.${reason}` as Parameters<typeof schedulesT>[0];
                      return (
                        <Badge key={reason} variant="destructive">
                          {schedulesT.has(key) ? schedulesT(key) : reason}
                        </Badge>
                      );
                    })}
                  </div>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}

      <p className="mt-auto pt-2 text-center text-xs text-muted-foreground">{t('footer')}</p>
    </main>
  );
}
