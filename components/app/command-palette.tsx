'use client';

import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useTheme } from 'next-themes';
import {
  BarChart3,
  Bot,
  CalendarCog,
  CalendarDays,
  Database,
  FileUp,
  Languages,
  LayoutDashboard,
  Moon,
  Search,
  Settings2,
  SlidersHorizontal,
} from 'lucide-react';
import { Link, usePathname, useRouter } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { setLocalePreferenceAction } from '@/lib/actions/settings';
import { cn } from '@/lib/utils';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';

type PaletteItem = {
  id: string;
  label: string;
  group: 'pages' | 'actions';
  href?: string;
  action?: 'theme' | 'language';
  Icon: typeof LayoutDashboard;
};

/**
 * Ctrl/Cmd+K command palette: jump to pages and run quick actions
 * (toggle theme, switch language). Arrow keys + Enter work; Esc closes
 * via the dialog primitive. Labels are fully localized.
 */
export function CommandPalette() {
  const t = useTranslations('AppShell');
  const common = useTranslations('Common');
  const locale = useLocale();
  const pathname = usePathname();
  const router = useRouter();
  const { setTheme, resolvedTheme } = useTheme();
  const [, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const items = useMemo<PaletteItem[]>(
    () => [
      { id: 'dashboard', label: common('dashboard'), group: 'pages', href: '/dashboard', Icon: LayoutDashboard },
      { id: 'data', label: common('data'), group: 'pages', href: '/data', Icon: Database },
      { id: 'import', label: t('importData'), group: 'pages', href: '/data/import', Icon: FileUp },
      { id: 'generate', label: common('generate'), group: 'pages', href: '/generate', Icon: CalendarCog },
      { id: 'constraints', label: common('constraints'), group: 'pages', href: '/constraints', Icon: SlidersHorizontal },
      { id: 'schedules', label: common('schedules'), group: 'pages', href: '/schedules', Icon: CalendarDays },
      { id: 'benchmark', label: common('benchmark'), group: 'pages', href: '/benchmark', Icon: BarChart3 },
      { id: 'assistant', label: common('assistant'), group: 'pages', href: '/assistant', Icon: Bot },
      { id: 'settings', label: common('settings'), group: 'pages', href: '/settings', Icon: Settings2 },
      { id: 'theme', label: t('toggleTheme'), group: 'actions', action: 'theme', Icon: Moon },
      { id: 'language', label: t('switchLanguage'), group: 'actions', action: 'language', Icon: Languages },
    ],
    [common, t],
  );

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return items;
    return items.filter((item) => item.label.toLowerCase().includes(needle));
  }, [items, query]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setOpen((value) => !value);
      }
    }

    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  function runItem(item: PaletteItem) {
    setOpen(false);

    if (item.href) {
      router.push(item.href);
      return;
    }

    if (item.action === 'theme') {
      setTheme(resolvedTheme === 'dark' ? 'light' : 'dark');
      return;
    }

    if (item.action === 'language') {
      const nextLocale: Locale = locale === 'ar' ? 'en' : 'ar';
      startTransition(async () => {
        await setLocalePreferenceAction(nextLocale);
        router.replace(pathname, { locale: nextLocale });
        router.refresh();
      });
    }
  }

  function onInputKeyDown(event: React.KeyboardEvent) {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((index) => Math.min(index + 1, filtered.length - 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((index) => Math.max(index - 1, 0));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const item = filtered[activeIndex];
      if (item) runItem(item);
    }
  }

  useEffect(() => {
    const active = listRef.current?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`);
    active?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  let runningIndex = -1;
  const groups: Array<{ key: PaletteItem['group']; label: string }> = [
    { key: 'pages', label: t('pagesGroup') },
    { key: 'actions', label: t('actionsGroup') },
  ];

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={t('commandPalette')}
        aria-haspopup="dialog"
        className="flex h-10 min-w-10 items-center justify-center gap-2 rounded-lg border border-input bg-background px-2 text-muted-foreground shadow-sm transition-colors hover:border-teal-300 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 sm:min-w-56 sm:justify-start sm:px-3 dark:hover:border-teal-700"
      >
        <Search className="size-4 shrink-0" />
        <span className="hidden flex-1 truncate text-start text-sm sm:block">
          {t('commandPlaceholder')}
        </span>
        <kbd
          aria-hidden="true"
          className="hidden items-center gap-0.5 rounded-md border bg-muted px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted-foreground sm:flex"
        >
          Ctrl K
        </kbd>
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="top-[12%] max-w-xl -translate-y-0 gap-0 overflow-hidden p-0 sm:top-[18%]">
          <DialogTitle className="sr-only">{t('commandPalette')}</DialogTitle>
          <DialogDescription className="sr-only">{t('commandPlaceholder')}</DialogDescription>

          <div className="flex items-center gap-2 border-b px-4">
            <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <Input
              ref={inputRef}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={onInputKeyDown}
              placeholder={t('commandPlaceholder')}
              aria-label={t('commandPalette')}
              role="combobox"
              aria-expanded={filtered.length > 0}
              aria-controls="command-palette-list"
              aria-activedescendant={
                filtered[activeIndex] ? `command-item-${filtered[activeIndex].id}` : undefined
              }
              className="h-12 border-0 px-0 shadow-none focus-visible:ring-0 focus-visible:ring-offset-0"
            />
          </div>

          <div
            id="command-palette-list"
            ref={listRef}
            role="listbox"
            aria-label={t('commandPalette')}
            className="max-h-80 overflow-y-auto p-2"
          >
            {filtered.length === 0 ? (
              <p className="px-3 py-8 text-center text-sm text-muted-foreground">{t('noResults')}</p>
            ) : (
              groups.map((group) => {
                const groupItems = filtered.filter((item) => item.group === group.key);
                if (groupItems.length === 0) return null;

                return (
                  <div key={group.key} className="py-1">
                    <p className="px-2 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                      {group.label}
                    </p>
                    {groupItems.map((item) => {
                      runningIndex += 1;
                      const index = runningIndex;
                      const Icon = item.Icon;
                      const active = index === activeIndex;

                      return item.href ? (
                        <Link
                          key={item.id}
                          id={`command-item-${item.id}`}
                          role="option"
                          aria-selected={active}
                          data-index={index}
                          href={item.href}
                          onClick={() => setOpen(false)}
                          onMouseEnter={() => setActiveIndex(index)}
                          className={cn(
                            'flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition-colors',
                            active ? 'bg-accent text-accent-foreground' : 'text-foreground',
                          )}
                        >
                          <Icon className="size-4 shrink-0 text-primary" />
                          <span className="min-w-0 flex-1 truncate">{item.label}</span>
                          {active ? (
                            <span aria-hidden="true" className="h-4 w-0.5 rounded-full bg-gold-500" />
                          ) : null}
                        </Link>
                      ) : (
                        <button
                          key={item.id}
                          id={`command-item-${item.id}`}
                          type="button"
                          role="option"
                          aria-selected={active}
                          data-index={index}
                          onClick={() => runItem(item)}
                          onMouseEnter={() => setActiveIndex(index)}
                          className={cn(
                            'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-start text-sm transition-colors',
                            active ? 'bg-accent text-accent-foreground' : 'text-foreground',
                          )}
                        >
                          <Icon className="size-4 shrink-0 text-primary" />
                          <span className="min-w-0 flex-1 truncate">{item.label}</span>
                          {active ? (
                            <span aria-hidden="true" className="h-4 w-0.5 rounded-full bg-gold-500" />
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                );
              })
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
