import { getTranslations } from 'next-intl/server';
import { CheckCircle2, CalendarRange, Users, Languages } from 'lucide-react';
import { Logo } from '@/components/logo';
import { LocaleSwitcher } from '@/components/locale-switcher';
import { ThemeToggle } from '@/components/theme-toggle';
import { Link } from '@/i18n/navigation';

const points = [
  { key: 'point1', icon: CalendarRange },
  { key: 'point2', icon: Users },
  { key: 'point3', icon: Languages },
] as const;

export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  const t = await getTranslations('Auth.layout');
  const common = await getTranslations('Common');

  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.05fr_0.95fr]">
      <aside className="relative hidden overflow-hidden bg-slate-950 text-slate-50 lg:flex lg:flex-col lg:justify-between">
        <div
          className="absolute inset-0 bg-[radial-gradient(40rem_26rem_at_20%_0%,rgba(99,102,241,0.45),transparent_65%),radial-gradient(34rem_22rem_at_90%_90%,rgba(16,185,129,0.28),transparent_60%)]"
          aria-hidden="true"
        />
        <div className="relative p-10">
          <Logo label={common('appName')} className="text-slate-50" />
        </div>
        <div className="relative space-y-8 px-10 pb-14">
          <div className="space-y-4">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-indigo-300">
              {common('tagline')}
            </p>
            <h2 className="max-w-md text-3xl font-bold leading-tight tracking-tight">
              {t('tagline')}
            </h2>
          </div>
          <ul className="space-y-3 text-sm text-slate-300">
            {points.map(({ key, icon: Icon }) => (
              <li key={key} className="flex items-center gap-3">
                <span className="flex size-8 items-center justify-center rounded-lg bg-white/10 text-indigo-200">
                  <Icon className="size-4" />
                </span>
                {t(key)}
              </li>
            ))}
          </ul>
        </div>
        <div className="relative border-t border-white/10 px-10 py-5 text-xs text-slate-400">
          {common('appName')} · {common('tagline')}
        </div>
      </aside>

      <div className="flex min-h-dvh flex-col">
        <header className="flex items-center justify-between gap-3 px-4 py-4 sm:px-6">
          <div className="lg:invisible">
            <Logo label={common('appName')} />
          </div>
          <div className="flex items-center gap-1">
            <LocaleSwitcher />
            <ThemeToggle />
          </div>
        </header>

        <main className="flex flex-1 items-center justify-center px-4 pb-12 pt-4 sm:px-6">
          <div className="w-full max-w-md">{children}</div>
        </main>

        <footer className="px-4 pb-6 text-center text-xs text-muted-foreground sm:px-6">
          <Link href="/" className="inline-flex items-center gap-1.5 hover:text-foreground">
            <CheckCircle2 className="size-3.5" />
            {common('home')}
          </Link>
        </footer>
      </div>
    </div>
  );
}
