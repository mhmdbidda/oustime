import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import {
  ArrowRight,
  CalendarCheck,
  CalendarRange,
  Clock3,
  Cpu,
  DoorOpen,
  GitBranch,
  GraduationCap,
  Languages,
  Network,
  Share2,
  ShieldCheck,
  Sparkles,
  Upload,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Logo } from '@/components/logo';
import { LocaleSwitcher } from '@/components/locale-switcher';
import { ThemeToggle } from '@/components/theme-toggle';
import { Link } from '@/i18n/navigation';
import { getSessionContext } from '@/lib/auth/session';
import { localePath } from '@/lib/locale';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'Meta' });
  return { title: t('title'), description: t('description') };
}

const features = [
  { key: 'graph', icon: Network },
  { key: 'algorithms', icon: Cpu },
  { key: 'constraints', icon: GitBranch },
  { key: 'rooms', icon: DoorOpen },
  { key: 'exam', icon: GraduationCap },
  { key: 'rtl', icon: Languages },
] as const;

const steps = [
  { key: 'import', icon: Upload },
  { key: 'generate', icon: Sparkles },
  { key: 'publish', icon: Share2 },
] as const;

const howCards = [
  { key: 'sessions', icon: CalendarRange },
  { key: 'conflicts', icon: Network },
  { key: 'slots', icon: Clock3 },
] as const;

const previewDays = ['mon', 'tue', 'wed', 'thu', 'sun'] as const;

const previewSessions: Record<string, { label: string; tone: string; span?: string }> = {
  'mon-1': { label: 'CS 201', tone: 'bg-teal-700/10 text-teal-800 dark:text-teal-200' },
  'tue-2': { label: 'MATH 101', tone: 'bg-gold-500/15 text-gold-800 dark:text-gold-200' },
  'wed-0': { label: 'PHYS 210', tone: 'bg-teal-500/15 text-teal-800 dark:text-teal-200' },
  'thu-3': { label: 'CS 201 · Lab', tone: 'bg-gold-700/10 text-gold-800 dark:text-gold-200' },
  'sun-1': { label: 'ENGL 110', tone: 'bg-teal-300/20 text-teal-800 dark:text-teal-200' },
  'wed-2': { label: 'MATH 101', tone: 'bg-gold-500/15 text-gold-800 dark:text-gold-200' },
};

export default async function LandingPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const context = await getSessionContext();

  if (context) {
    redirect(localePath(locale, context.active ? '/dashboard' : '/onboarding'));
  }

  const t = await getTranslations('Landing');
  const common = await getTranslations('Common');
  const navigation = await getTranslations('Navigation');
  const days = await getTranslations('DaysShort');

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-40 border-b border-border/60 bg-background/80 backdrop-blur-xl">
        <div className="page-container flex h-16 items-center justify-between gap-4">
          <Logo label={navigation('backHome')} />
          <nav className="hidden items-center gap-6 text-sm font-medium text-muted-foreground md:flex">
            <a className="transition-colors hover:text-foreground" href="#features">
              {navigation('features')}
            </a>
            <a className="transition-colors hover:text-foreground" href="#how-it-works">
              {navigation('howItWorks')}
            </a>
          </nav>
          <div className="flex items-center gap-1.5">
            <LocaleSwitcher />
            <ThemeToggle />
            <Button variant="ghost" size="sm" className="hidden sm:inline-flex" asChild>
              <Link href="/login">{navigation('signIn')}</Link>
            </Button>
            <Button size="sm" asChild>
              <Link href="/signup">{navigation('getStarted')}</Link>
            </Button>
          </div>
        </div>
      </header>

      <main id="main-content" className="flex-1">
        <section className="hero-glow relative overflow-hidden border-b border-border/60">
          <div
            className="grid-backdrop pointer-events-none absolute inset-0 opacity-70"
            aria-hidden="true"
          />
          <div className="page-container relative grid items-center gap-12 py-16 md:py-24 lg:grid-cols-[1.05fr_0.95fr]">
            <div className="max-w-xl animate-fade-in space-y-7">
              <Badge
                variant="outline"
                className="gap-1.5 border-primary/30 bg-background/70 px-3 py-1 text-primary"
              >
                <CalendarCheck className="size-3.5" />
                {t('badge')}
              </Badge>
              <h1 className="text-4xl font-bold leading-[1.1] tracking-tight sm:text-5xl lg:text-6xl">
                {t('titleLine1')}{' '}
                <span className="bg-gradient-to-br from-teal-700 to-teal-500 bg-clip-text text-transparent dark:from-teal-300 dark:to-teal-100">
                  {t('titleHighlight')}
                </span>
                <span aria-hidden="true" className="mt-3 block h-1.5 w-24 rounded-full bg-gold-500" />
              </h1>
              <p className="text-lg leading-8 text-muted-foreground">{t('description')}</p>
              <div className="flex flex-col gap-3 sm:flex-row">
                <Button size="lg" asChild>
                  <Link href="/signup">
                    {t('primaryCta')}
                    <ArrowRight className="size-4 rtl:rotate-180" />
                  </Link>
                </Button>
                <Button size="lg" variant="outline" asChild>
                  <a href="#features">{t('secondaryCta')}</a>
                </Button>
              </div>
              <ul className="flex flex-col gap-3 pt-2 text-sm text-muted-foreground sm:flex-row sm:flex-wrap sm:gap-x-5">
                <li className="flex items-center gap-2">
                  <ShieldCheck className="size-4 text-primary" />
                  {t('stats.sessions')}
                </li>
                <li className="flex items-center gap-2">
                  <Cpu className="size-4 text-primary" />
                  {t('stats.algorithms')}
                </li>
                <li className="flex items-center gap-2">
                  <Languages className="size-4 text-primary" />
                  {t('stats.languages')}
                </li>
              </ul>
            </div>

            <div className="relative mx-auto w-full max-w-xl animate-fade-in">
              <div
                className="absolute -inset-4 rounded-[2rem] bg-gradient-to-br from-primary/20 via-transparent to-gold-500/15 blur-2xl"
                aria-hidden="true"
              />
              <div className="surface relative overflow-hidden p-4 sm:p-5">
                <div className="mb-4 flex items-start justify-between gap-4">
                  <div>
                    <p className="flex items-center gap-2 text-sm font-semibold">
                      {t('preview.title')}
                      <Badge variant="gold" className="gap-1.5">
                        <span className="relative flex size-2" aria-hidden="true">
                          <span className="absolute inline-flex size-full animate-ping rounded-full bg-gold-600 opacity-60 motion-reduce:animate-none dark:bg-gold-300" />
                          <span className="relative inline-flex size-2 rounded-full bg-gold-700 dark:bg-gold-300" />
                        </span>
                        {t('livePreview')}
                      </Badge>
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">{t('preview.description')}</p>
                  </div>
                  <Badge variant="success" className="shrink-0">
                    {common('ready')}
                  </Badge>
                </div>
                <div className="overflow-hidden rounded-lg border bg-background/70">
                  <div className="grid grid-cols-[2.75rem_repeat(5,minmax(0,1fr))] border-b bg-muted/50 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                    <div className="px-2 py-2">{t('preview.period')}</div>
                    {previewDays.map((day) => (
                      <div key={day} className="border-s border-border/50 px-1.5 py-2 text-center">
                        {days(day)}
                      </div>
                    ))}
                  </div>
                  {[0, 1, 2, 3].map((period) => (
                    <div
                      key={period}
                      className="grid grid-cols-[2.75rem_repeat(5,minmax(0,1fr))] border-b border-border/40 last:border-0"
                    >
                      <div className="flex items-center px-2 py-2 text-[10px] text-muted-foreground">
                        {period + 8}:00
                      </div>
                      {previewDays.map((day) => {
                        const session = previewSessions[`${day}-${period}`];
                        return (
                          <div key={`${day}-${period}`} className="border-s border-border/40 p-1">
                            {session ? (
                              <div
                                className={`rounded px-1.5 py-2 text-[10px] font-semibold leading-tight transition-shadow hover:shadow-soft ${session.tone} ${
                                  day === 'mon' && period === 1
                                    ? 'ring-2 ring-gold-500/70 motion-safe:animate-pulse'
                                    : ''
                                }`}
                              >
                                {session.label}
                              </div>
                            ) : (
                              <div className="h-8 rounded border border-dashed border-border/40" />
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ))}
                </div>
                <div className="mt-4 flex items-center justify-between text-[11px] text-muted-foreground">
                  <span className="flex items-center gap-1.5">
                    <span className="size-2 rounded-full bg-success" />
                    {common('ready')}
                  </span>
                  <span>{t('preview.empty')}</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section id="features" className="page-container scroll-mt-20 py-16 md:py-24">
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">{t('featuresTitle')}</h2>
            <p className="mt-3 text-muted-foreground">{t('featuresDescription')}</p>
          </div>
          <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {features.map(({ key, icon: Icon }) => (
              <div key={key} className="surface group p-6 transition-shadow hover:shadow-lift">
                <div className="mb-4 flex size-10 items-center justify-center rounded-lg bg-primary/10 text-primary transition-colors group-hover:bg-primary group-hover:text-primary-foreground group-hover:shadow-gold">
                  <Icon className="size-5" />
                </div>
                <h3 className="font-semibold">{t(`features.${key}.title`)}</h3>
                <p className="mt-1.5 text-sm leading-6 text-muted-foreground">
                  {t(`features.${key}.description`)}
                </p>
              </div>
            ))}
          </div>
        </section>

        <section id="how-it-works" className="border-y border-border/60 bg-muted/30">
          <div className="page-container grid gap-12 py-16 md:py-24 lg:grid-cols-[0.8fr_1.2fr]">
            <div className="max-w-md">
              <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">{t('howTitle')}</h2>
              <p className="mt-3 text-muted-foreground">{t('howDescription')}</p>
            </div>
            <div className="space-y-4">
              <ol className="relative space-y-4">
                <span
                  aria-hidden="true"
                  className="absolute bottom-6 start-6 top-6 w-px bg-gradient-to-b from-gold-500/70 via-teal-500/40 to-transparent rtl:bg-gradient-to-t"
                />
                {howCards.map(({ key, icon: Icon }, index) => (
                  <li key={key} className="surface relative flex gap-4 p-5 transition-shadow hover:shadow-lift">
                    <div className="relative flex size-11 shrink-0 items-center justify-center rounded-xl bg-teal-700 text-white shadow-soft dark:bg-teal-300 dark:text-teal-950">
                      <Icon className="size-5" />
                      <span className="[STRING_PLACEHOLDER_1]">
                        {index + 1}
                      </span>
                    </div>
                    <div>
                      <h3 className="font-semibold">{t(`howCards.${key}.title`)}</h3>
                      <p className="mt-1 text-sm leading-6 text-muted-foreground">
                        {t(`howCards.${key}.description`)}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
              <ol className="grid gap-3 pt-2 sm:grid-cols-3">
                {steps.map(({ key, icon: Icon }) => (
                  <li
                    key={key}
                    className="flex items-center gap-2.5 rounded-xl border border-dashed bg-background/60 px-3 py-2.5 text-sm"
                  >
                    <Icon className="size-4 shrink-0 text-gold-700 dark:text-gold-300" />
                    <span className="font-medium">{t(`steps.${key}.title`)}</span>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </section>

        <section className="page-container py-16 md:py-24">
          <div className="relative overflow-hidden rounded-3xl border border-primary/20 bg-gradient-to-br from-primary/10 via-background to-gold-500/10 px-6 py-12 text-center sm:px-12">
            <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">{t('titleLine1')}</h2>
            <p className="mx-auto mt-3 max-w-lg text-sm text-muted-foreground">
              {t('description')}
            </p>
            <Button size="lg" className="mt-6" asChild>
              <Link href="/signup">
                {t('primaryCta')}
                <ArrowRight className="size-4 rtl:rotate-180" />
              </Link>
            </Button>
          </div>
        </section>
      </main>

      <footer className="border-t border-border/60">
        <div className="page-container flex flex-col items-center justify-between gap-3 py-6 text-xs text-muted-foreground sm:flex-row">
          <p>{t('footer')}</p>
          <p>{common('tagline')}</p>
        </div>
      </footer>
    </div>
  );
}
