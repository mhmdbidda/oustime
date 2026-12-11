'use client';

import { useEffect, useState, useTransition } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import {
  BarChart3,
  Bot,
  CalendarCog,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
  Database,
  LayoutDashboard,
  LogOut,
  Menu,
  PanelLeft,
  Settings2,
  SlidersHorizontal,
} from 'lucide-react';
import { Link, usePathname, useRouter } from '@/i18n/navigation';
import { cn, getInitials } from '@/lib/utils';
import type { Role } from '@/lib/permissions';
import { signOutAction } from '@/lib/actions/auth';
import { switchOrganizationAction } from '@/lib/actions/settings';
import { useErrorMessage } from '@/lib/hooks/use-error-message';
import { OrgBrand } from '@/components/org-brand';
import { CommandPalette } from '@/components/app/command-palette';
import { LocaleSwitcher } from '@/components/locale-switcher';
import { ThemeToggle } from '@/components/theme-toggle';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { toast } from 'sonner';

export type ShellOrganization = {
  id: string;
  name: string;
  nameAr?: string | null;
  logoUrl?: string | null;
  role: Role;
};

export type ShellUser = {
  name: string;
  email: string;
  avatarUrl: string | null;
};

type AppShellProps = {
  organizations: ShellOrganization[];
  activeOrganizationId: string;
  user: ShellUser;
  children: React.ReactNode;
};

const navGroups = [
  {
    labelKey: 'navWorkspace',
    items: [{ href: '/dashboard', key: 'dashboard', icon: LayoutDashboard }],
  },
  {
    labelKey: 'navData',
    items: [{ href: '/data', key: 'data', icon: Database }],
  },
  {
    labelKey: 'navScheduling',
    items: [
      { href: '/generate', key: 'generate', icon: CalendarCog },
      { href: '/constraints', key: 'constraints', icon: SlidersHorizontal },
      { href: '/schedules', key: 'schedules', icon: CalendarDays },
    ],
  },
  {
    labelKey: 'navAnalysis',
    items: [
      { href: '/benchmark', key: 'benchmark', icon: BarChart3 },
      { href: '/assistant', key: 'assistant', icon: Bot },
    ],
  },
  {
    labelKey: 'navSettings',
    items: [{ href: '/settings', key: 'settings', icon: Settings2 }],
  },
] as const;

const mobileNavItems = [
  { href: '/dashboard', key: 'dashboard', icon: LayoutDashboard },
  { href: '/data', key: 'data', icon: Database },
  { href: '/generate', key: 'generate', icon: CalendarCog },
  { href: '/schedules', key: 'schedules', icon: CalendarDays },
  { href: '/settings', key: 'settings', icon: Settings2 },
] as const;

const SIDEBAR_STORAGE_KEY = 'sidebar-collapsed';

function isNavActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

function WorkspaceSwitcher({
  organizations,
  activeOrganizationId,
  locale,
  collapsed,
  onNavigate,
}: {
  organizations: ShellOrganization[];
  activeOrganizationId: string;
  locale: string;
  collapsed?: boolean;
  onNavigate?: () => void;
}) {
  const t = useTranslations('AppShell');
  const roles = useTranslations('Roles');
  const router = useRouter();
  const errorMessage = useErrorMessage();
  const [pending, startTransition] = useTransition();
  const active = organizations.find((org) => org.id === activeOrganizationId) ?? organizations[0];

  if (!active) {
    return null;
  }

  function handleSwitch(organizationId: string) {
    if (organizationId === activeOrganizationId) {
      return;
    }

    startTransition(async () => {
      const result = await switchOrganizationAction(organizationId);

      if (result.ok) {
        router.refresh();
      } else {
        toast.error(errorMessage(result.code));
      }
    });
  }

  if (collapsed) {
    return (
      <div className="flex justify-center">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              disabled={pending || organizations.length <= 1}
              aria-label={t('workspaceMenu')}
              title={t('workspaceMenu')}
              className="rounded-xl transition-opacity hover:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-default"
            >
              <OrgBrand
                organization={active}
                locale={locale}
                size="md"
                showName={false}
              />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-64">
            <DropdownMenuLabel>{t('switchWorkspace')}</DropdownMenuLabel>
            <DropdownMenuSeparator />
            {organizations.map((org) => (
              <DropdownMenuItem
                key={org.id}
                onSelect={() => {
                  handleSwitch(org.id);
                  onNavigate?.();
                }}
                className="gap-2"
              >
                <OrgBrand organization={org} locale={locale} size="sm" subtitle={roles(org.role)} />
                {org.id === activeOrganizationId ? (
                  <Check className="ms-auto size-4 shrink-0 text-gold-600 dark:text-gold-400" />
                ) : null}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    );
  }

  const content = (
    <>
      <OrgBrand
        organization={active}
        locale={locale}
        size="md"
        subtitle={roles(active.role)}
        className="min-w-0 flex-1"
      />
      {organizations.length > 1 ? (
        <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
      ) : null}
    </>
  );

  if (organizations.length <= 1) {
    return (
      <div className="flex items-center rounded-xl border bg-muted/30 p-2.5 shadow-sm">{content}</div>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          disabled={pending}
          aria-label={t('workspaceMenu')}
          className="flex w-full items-center gap-2 rounded-xl border bg-muted/30 p-2.5 text-start shadow-sm transition-colors hover:border-teal-300 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60 dark:hover:border-teal-700"
        >
          {content}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72">
        <DropdownMenuLabel>{t('switchWorkspace')}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {organizations.map((org) => (
          <DropdownMenuItem
            key={org.id}
            onSelect={() => {
              handleSwitch(org.id);
              onNavigate?.();
            }}
            className="gap-2"
          >
            <OrgBrand organization={org} locale={locale} size="sm" subtitle={roles(org.role)} />
            {org.id === activeOrganizationId ? (
              <Check className="ms-auto size-4 shrink-0 text-gold-600 dark:text-gold-400" />
            ) : null}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function UserMenu({ user }: { user: ShellUser }) {
  const locale = useLocale();
  const t = useTranslations('UserMenu');
  const common = useTranslations('Common');
  const [pending, startTransition] = useTransition();

  function handleSignOut() {
    const formData = new FormData();
    formData.set('locale', locale);
    startTransition(async () => {
      await signOutAction(formData);
    });
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={t('label')}
          className="rounded-full transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          <Avatar className="size-9 border border-border/70 shadow-sm">
            {user.avatarUrl ? <AvatarImage src={user.avatarUrl} alt="" /> : null}
            <AvatarFallback>{getInitials(user.name || user.email)}</AvatarFallback>
          </Avatar>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel className="font-normal">
          <span className="block truncate text-sm font-semibold text-foreground">
            {user.name || common('unknownUser')}
          </span>
          <span className="mt-0.5 block truncate text-xs text-muted-foreground" dir="ltr">
            {user.email}
          </span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/settings">
            <Settings2 className="size-4" />
            {t('profile')}
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          disabled={pending}
          onSelect={(event) => {
            event.preventDefault();
            handleSignOut();
          }}
        >
          <LogOut className="size-4 rtl:rotate-180" />
          {pending ? common('signingOut') : t('signOut')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function SidebarBody({
  organizations,
  activeOrganizationId,
  locale,
  collapsed,
  onNavigate,
  onToggleCollapse,
}: {
  organizations: ShellOrganization[];
  activeOrganizationId: string;
  locale: string;
  collapsed?: boolean;
  onNavigate?: () => void;
  onToggleCollapse?: () => void;
}) {
  const t = useTranslations('AppShell');
  const common = useTranslations('Common');
  const pathname = usePathname();

  return (
    <div className="flex h-full flex-col gap-5">
      <div className={cn('space-y-2', collapsed && 'flex justify-center')}>
        {!collapsed ? (
          <p className="px-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            {t('workspace')}
          </p>
        ) : null}
        <WorkspaceSwitcher
          organizations={organizations}
          activeOrganizationId={activeOrganizationId}
          locale={locale}
          collapsed={collapsed}
          onNavigate={onNavigate}
        />
      </div>

      <nav aria-label={t('navigation')} className="flex-1 space-y-5 overflow-y-auto">
        {navGroups.map((group) => (
          <div key={group.labelKey} className="space-y-1">
            {!collapsed ? (
              <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                {t(group.labelKey)}
              </p>
            ) : null}
            {group.items.map((item) => {
              const active = isNavActive(pathname, item.href);
              const Icon = item.icon;
              const label = common(item.key);

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={onNavigate}
                  aria-current={active ? 'page' : undefined}
                  title={collapsed ? label : undefined}
                  aria-label={collapsed ? label : undefined}
                  className={cn(
                    'relative flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                    collapsed && 'justify-center px-0',
                    active
                      ? 'bg-accent text-accent-foreground shadow-sm'
                      : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      'absolute inset-y-1.5 start-0 w-1 rounded-full bg-gold-500 transition-opacity',
                      active ? 'opacity-100' : 'opacity-0',
                    )}
                  />
                  <Icon className="size-4 shrink-0" />
                  {!collapsed ? <span className="truncate">{label}</span> : null}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>

      {onToggleCollapse ? (
        <div className="border-t pt-3">
          <Button
            type="button"
            variant="ghost"
            size={collapsed ? 'icon' : 'default'}
            className={cn('w-full text-muted-foreground', !collapsed && 'justify-start')}
            onClick={onToggleCollapse}
            aria-label={collapsed ? t('expandSidebar') : t('collapseSidebar')}
            aria-expanded={!collapsed}
            title={collapsed ? t('expandSidebar') : t('collapseSidebar')}
          >
            <PanelLeft className={cn('size-4', collapsed && 'rotate-180 rtl:rotate-0')} />
            {!collapsed ? <span>{t('collapseSidebar')}</span> : null}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

export function AppShell({ organizations, activeOrganizationId, user, children }: AppShellProps) {
  const t = useTranslations('AppShell');
  const common = useTranslations('Common');
  const locale = useLocale();
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    try {
      setCollapsed(window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === '1');
    } catch {
      setCollapsed(false);
    }
  }, []);

  function toggleCollapsed() {
    setCollapsed((value) => {
      const next = !value;
      try {
        window.localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // Storage may be unavailable; collapsing still works for the session.
      }
      return next;
    });
  }

  const title = pathname.startsWith('/settings')
    ? common('settings')
    : pathname.startsWith('/assistant')
      ? common('assistant')
      : pathname.startsWith('/benchmark')
        ? common('benchmark')
        : pathname.startsWith('/generate')
          ? common('generate')
          : pathname.startsWith('/constraints')
            ? common('constraints')
            : pathname.startsWith('/schedules')
              ? common('schedules')
              : pathname.startsWith('/data/import')
                ? t('importData')
                : pathname.startsWith('/data')
                  ? common('data')
                  : common('dashboard');
  const showDashboardCrumb = !pathname.startsWith('/dashboard');
  // The schedule editor is a full-height workspace: it owns its own
  // toolbar, scrolling grid, and side panel, so the main region gives it
  // the whole remaining viewport (no page-container padding) instead of
  // leaving dead space below a capped grid.
  const isWorkspace = pathname.endsWith('/edit');

  return (
    <div
      className={cn(
        'flex flex-col bg-muted/20',
        // Workspace routes get a definite viewport height so the flex
        // chain constrains the editor's internal scroll regions.
        isWorkspace ? 'h-dvh overflow-hidden' : 'min-h-dvh',
      )}
    >
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:start-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-background focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:shadow-lift"
      >
        {t('skipToContent')}
      </a>

      <aside
        className={cn(
          'fixed inset-y-0 start-0 z-30 hidden border-e bg-background print:hidden lg:flex lg:flex-col',
          collapsed ? 'w-[4.75rem]' : 'w-72',
        )}
      >
        <div className={cn('flex-1 overflow-y-auto', collapsed ? 'p-3' : 'p-4')}>
          <SidebarBody
            organizations={organizations}
            activeOrganizationId={activeOrganizationId}
            locale={locale}
            collapsed={collapsed}
            onToggleCollapse={toggleCollapsed}
          />
        </div>
      </aside>

      <div
        className={cn(
          'flex min-h-0 flex-1 flex-col transition-[padding] duration-200 print:ps-0',
          collapsed ? 'lg:ps-[4.75rem]' : 'lg:ps-72',
        )}
      >
        <header className="sticky top-0 z-20 shrink-0 border-b bg-background/85 backdrop-blur-xl print:hidden">
          <div className="flex h-16 items-center gap-2 px-4 sm:px-6 lg:px-8">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="lg:hidden"
              aria-label={common('openMenu')}
              onClick={() => setMobileOpen(true)}
            >
              <Menu className="size-5" />
            </Button>

            <nav aria-label={t('navigation')} className="flex min-w-0 items-center gap-1.5 text-sm">
              {showDashboardCrumb ? (
                <>
                  <Link
                    href="/dashboard"
                    className="hidden shrink-0 font-medium text-muted-foreground transition-colors hover:text-foreground sm:block"
                  >
                    {common('dashboard')}
                  </Link>
                  <ChevronRight
                    aria-hidden="true"
                    className="hidden size-4 shrink-0 text-muted-foreground rtl:-scale-x-100 sm:block"
                  />
                </>
              ) : null}
              <span aria-current="page" className="truncate font-semibold">
                {title}
              </span>
            </nav>

            <div className="ms-auto flex items-center gap-1">
              <CommandPalette />
              <LocaleSwitcher />
              <ThemeToggle />
              <UserMenu user={user} />
            </div>
          </div>
        </header>

        <main
          id="main-content"
          className={cn(
            'flex-1',
            isWorkspace
              ? 'flex min-h-0 flex-col px-0 pb-[calc(3.5rem+env(safe-area-inset-bottom))] pt-0 print:pb-0 lg:pb-0'
              : // min-h-0: main is a flex item of the shell column; automatic
                // minimum sizing would propagate tall scroll-region overflow
                // (e.g. the unscheduled list) into the document height.
                'page-container min-h-0 pb-[calc(4.75rem+env(safe-area-inset-bottom))] pt-6 sm:pt-8 lg:pb-10',
          )}
        >
          {/* Normal pages stay in block layout: making the page root a flex
              item lets a tall internal scroll region (e.g. the schedule
              grid table) propagate its overflow to the document height,
              leaving screens of blank scroll after the last section. Only
              the editor workspace opts into the flex-column chain. */}
          <div
            key={pathname}
            className={cn(
              'animate-page-in',
              isWorkspace && 'flex min-h-0 flex-1 flex-col',
            )}
          >
            {children}
          </div>
        </main>
      </div>

      <nav
        aria-label={t('navigation')}
        className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl print:hidden lg:hidden"
      >
        <div className="grid grid-cols-5">
          {mobileNavItems.map((item) => {
            const active = isNavActive(pathname, item.href);
            const Icon = item.icon;

            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'relative flex min-h-14 flex-col items-center justify-center gap-1 px-1 py-1.5 text-[10px] font-medium transition-colors',
                  active ? 'text-primary' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    'absolute inset-x-6 top-0 h-0.5 rounded-full bg-gold-500 transition-opacity',
                    active ? 'opacity-100' : 'opacity-0',
                  )}
                />
                <Icon className="size-5" />
                <span className="max-w-full truncate">{common(item.key)}</span>
              </Link>
            );
          })}
        </div>
      </nav>

      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="start" className="w-80 max-w-[85vw] gap-0 p-0">
          <SheetHeader className="border-b px-4 py-4 pe-12">
            <SheetTitle className="sr-only">{common('menu')}</SheetTitle>
            <SheetDescription className="sr-only">{t('navigation')}</SheetDescription>
          </SheetHeader>
          <div className="flex-1 overflow-y-auto p-4">
            <SidebarBody
              organizations={organizations}
              activeOrganizationId={activeOrganizationId}
              locale={locale}
              onNavigate={() => setMobileOpen(false)}
            />
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
