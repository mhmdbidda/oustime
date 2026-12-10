'use client';

import { useState, useTransition } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import {
  BarChart3,
  Building2,
  CalendarCog,
  CalendarDays,
  Check,
  ChevronDown,
  Database,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  Bot,
} from 'lucide-react';
import { Link, usePathname, useRouter } from '@/i18n/navigation';
import { cn, getInitials } from '@/lib/utils';
import type { Role } from '@/lib/permissions';
import { signOutAction } from '@/lib/actions/auth';
import { switchOrganizationAction } from '@/lib/actions/settings';
import { useErrorMessage } from '@/lib/hooks/use-error-message';
import { Logo } from '@/components/logo';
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

const navItems = [
  { href: '/dashboard', key: 'dashboard', icon: LayoutDashboard },
  { href: '/data', key: 'data', icon: Database },
  { href: '/generate', key: 'generate', icon: CalendarCog },
  { href: '/constraints', key: 'constraints', icon: SlidersHorizontal },
  { href: '/schedules', key: 'schedules', icon: CalendarDays },
  { href: '/benchmark', key: 'benchmark', icon: BarChart3 },
  { href: '/assistant', key: 'assistant', icon: Bot },
  { href: '/settings', key: 'settings', icon: Settings2 },
] as const;

function WorkspaceSwitcher({
  organizations,
  activeOrganizationId,
  onNavigate,
}: {
  organizations: ShellOrganization[];
  activeOrganizationId: string;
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

  const content = (
    <span className="flex min-w-0 flex-1 items-center gap-2.5 text-start">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
        <Building2 className="size-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold leading-tight">{active.name}</span>
        <span className="mt-0.5 block truncate text-xs text-muted-foreground">
          {roles(active.role)}
        </span>
      </span>
    </span>
  );

  if (organizations.length <= 1) {
    return <div className="flex items-center rounded-lg border bg-muted/30 p-2.5">{content}</div>;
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

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          disabled={pending}
          aria-label={t('workspaceMenu')}
          className="flex w-full items-center gap-2 rounded-lg border bg-muted/30 p-2.5 text-start transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
        >
          {content}
          <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-60">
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
            <Building2 className="size-4 text-muted-foreground" />
            <span className="min-w-0 flex-1 truncate">{org.name}</span>
            <span className="text-xs text-muted-foreground">{roles(org.role)}</span>
            {org.id === activeOrganizationId ? <Check className="size-4 text-primary" /> : null}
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
          className="rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          <Avatar className="size-9 border">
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
  onNavigate,
}: {
  organizations: ShellOrganization[];
  activeOrganizationId: string;
  onNavigate?: () => void;
}) {
  const t = useTranslations('AppShell');
  const common = useTranslations('Common');
  const pathname = usePathname();

  return (
    <div className="flex h-full flex-col gap-5">
      <div className="flex items-center justify-between gap-2">
        <Logo label={common('appName')} onClick={onNavigate} />
      </div>

      <div className="space-y-2">
        <p className="px-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
          {t('workspace')}
        </p>
        <WorkspaceSwitcher
          organizations={organizations}
          activeOrganizationId={activeOrganizationId}
          onNavigate={onNavigate}
        />
      </div>

      <nav aria-label={t('navigation')} className="flex-1 space-y-1">
        {navItems.map((item) => {
          const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
          const Icon = item.icon;

          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={onNavigate}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                active
                  ? 'bg-primary/10 text-primary'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground',
              )}
            >
              <Icon className="size-4" />
              {common(item.key)}
            </Link>
          );
        })}
      </nav>

      <div className="rounded-lg border border-dashed bg-muted/30 p-3">
        <p className="flex items-center gap-1.5 text-xs font-semibold">
          <Sparkles className="size-3.5 text-primary" />
          {common('appName')}
        </p>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">{t('phaseNotice')}</p>
      </div>
    </div>
  );
}

export function AppShell({ organizations, activeOrganizationId, user, children }: AppShellProps) {
  const t = useTranslations('AppShell');
  const common = useTranslations('Common');
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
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
              : pathname.startsWith('/data')
                ? common('data')
                : common('dashboard');

  return (
    <div className="min-h-dvh bg-muted/20">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:start-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-background focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:shadow-lift"
      >
        {t('skipToContent')}
      </a>

      <aside className="fixed inset-y-0 start-0 z-30 hidden w-64 border-e bg-background lg:flex lg:flex-col print:hidden">
        <div className="flex-1 overflow-y-auto p-4">
          <SidebarBody organizations={organizations} activeOrganizationId={activeOrganizationId} />
        </div>
      </aside>

      <div className="lg:ps-64 print:ps-0">
        <header className="sticky top-0 z-20 border-b bg-background/85 backdrop-blur-xl print:hidden">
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
            <span className="hidden text-sm font-semibold sm:block">{title}</span>
            <div className="ms-auto flex items-center gap-1">
              <LocaleSwitcher />
              <ThemeToggle />
              <UserMenu user={user} />
            </div>
          </div>
        </header>

        <main id="main-content" className="page-container py-6 sm:py-8">
          {children}
        </main>
      </div>

      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="start" className="w-72 gap-0 p-0">
          <SheetHeader className="border-b px-4 py-4 pe-10">
            <SheetTitle className="sr-only">{common('menu')}</SheetTitle>
            <SheetDescription className="sr-only">{common('appName')}</SheetDescription>
          </SheetHeader>
          <div className="flex-1 overflow-y-auto p-4">
            <SidebarBody
              organizations={organizations}
              activeOrganizationId={activeOrganizationId}
              onNavigate={() => setMobileOpen(false)}
            />
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
