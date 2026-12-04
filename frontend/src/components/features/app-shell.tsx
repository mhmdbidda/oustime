"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  BookOpen,
  CalendarDays,
  Database,
  DoorOpen,
  Languages,
  LogIn,
  LogOut,
  Moon,
  Settings,
  Sun,
  Upload,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useApp, useTheme } from "@/hooks/use-app";
import { CommandPanel } from "./command-panel";

export function BrandMark({ large = false }: { large?: boolean }) {
  return (
    <span className={large ? "brand-mark large" : "brand-mark"} aria-hidden="true">
      <span />
      <span />
      <span />
    </span>
  );
}

export function LangToggle() {
  const { locale, setLocale, t } = useApp();
  return (
    <Button
      variant="ghost"
      aria-label={t("language")}
      onClick={() => setLocale(locale === "ar" ? "en" : "ar")}
    >
      <Languages size={18} />
      <span>{t(locale === "ar" ? "langEnglish" : "langArabic")}</span>
    </Button>
  );
}

export function ThemeToggle() {
  const { t } = useApp();
  const { theme, setTheme } = useTheme();
  return (
    <Button
      variant="ghost"
      size="icon"
      title={t(theme === "dark" ? "light" : "dark")}
      aria-label={t("theme")}
      onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
    >
      {theme === "dark" ? <Sun /> : <Moon />}
    </Button>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const { t, role, setRole, user, isAuthenticated, logout, welcomeOpen, dismissWelcome } = useApp();
  const pathname = usePathname();
  const router = useRouter();
  const queryClient = useQueryClient();
  const isPublicPage = pathname === "/" || pathname === "/auth";

  const tabs = [
    { to: "/data" as const, key: "data" as const, icon: Database },
    { to: "/timetable" as const, key: "timetable" as const, icon: CalendarDays },
    { to: "/rooms" as const, key: "freeRooms" as const, icon: DoorOpen },
    ...(role === "admin" ? [{ to: "/import" as const, key: "import" as const, icon: Upload }] : []),
    { to: "/settings" as const, key: "settings" as const, icon: Settings },
  ];

  const handleSignOut = async () => {
    await queryClient.cancelQueries();
    queryClient.clear();
    logout();
    toast.success(t("signedOut"));
    router.replace("/auth?mode=login");
  };

  const handleRoleChange = (nextRole: "student" | "admin") => {
    setRole(nextRole);
    if (nextRole === "student" && pathname === "/import") {
      router.replace("/data");
    }
  };

  return (
    <>
      <header className="app-header">
        <Link href="/" className="brand">
          <BrandMark />
          <span>
            <strong>{t("appName")}</strong>
            <small>{t("tagline")}</small>
          </span>
        </Link>
        <div className="header-controls">
          {!isPublicPage && !isAuthenticated && (
            <div className="segmented role-control">
              {(["student", "admin"] as const).map((r) => (
                <Button
                  key={r}
                  variant="segment"
                  data-active={role === r}
                  aria-pressed={role === r}
                  onClick={() => handleRoleChange(r)}
                >
                  {t(r)}
                </Button>
              ))}
            </div>
          )}
          <LangToggle />
          <ThemeToggle />
          {isAuthenticated && user ? (
            <>
              <span className="user-chip">
                {user.fullName} · {t(user.role)}
              </span>
              <Button
                variant="ghost"
                size="icon"
                title={t("signOut")}
                aria-label={t("signOut")}
                onClick={() => void handleSignOut()}
              >
                <LogOut />
              </Button>
            </>
          ) : isPublicPage ? (
            pathname !== "/auth" && (
              <>
                <Button variant="ghost" asChild>
                  <Link href="/auth?mode=login">
                    {t("signIn")}
                  </Link>
                </Button>
                <Button asChild>
                  <Link href="/auth?mode=signup">
                    {t("signUp")}
                  </Link>
                </Button>
              </>
            )
          ) : (
            <Button variant="outline" asChild>
              <Link href={`/auth?mode=login&redirect=${encodeURIComponent(pathname)}`}>
                <LogIn />
                {t("signIn")}
              </Link>
            </Button>
          )}
        </div>
      </header>
      {!isPublicPage && (
        <nav className="main-nav" aria-label={t("appName")}>
          {tabs.map(({ to, key, icon: Icon }) => (
            <Button key={key} variant="tab" data-active={pathname === to} asChild>
              <Link href={to} aria-current={pathname === to ? "page" : undefined}>
                <Icon />
                {t(key)}
              </Link>
            </Button>
          ))}
        </nav>
      )}
      <main className={isPublicPage ? undefined : "main-content"}>{children}</main>
      {!isPublicPage && <CommandPanel />}
      <Dialog
        open={!isPublicPage && welcomeOpen}
        onOpenChange={(open) => {
          if (!open) dismissWelcome();
        }}
      >
        <DialogContent className="welcome-dialog">
          <BrandMark large />
          <DialogTitle>{t("welcomeTitle")}</DialogTitle>
          <DialogDescription>{t("welcomeBody")}</DialogDescription>
          <div className="welcome-options">
            <div>
              <BookOpen />
              <strong>{t("welcomeStudent")}</strong>
            </div>
            <div>
              <Users />
              <strong>{t("welcomeAdmin")}</strong>
            </div>
          </div>
          <Button onClick={dismissWelcome}>
            {t("getStarted")}
            <ArrowRight className="rtl:rotate-180" />
          </Button>
        </DialogContent>
      </Dialog>
    </>
  );
}