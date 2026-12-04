"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { ThemeProvider, useTheme } from "next-themes";
import en from "@/messages/en.json";
import ar from "@/messages/ar.json";
import { ApiError, setAuthToken } from "@/lib/api";
import type { AuthResponse, AuthUser, BusyTime, Locale, Preferences, Role, Timetable } from "@/types";

export type MessageKey = keyof typeof en;

interface AppContextValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (key: MessageKey) => string;
  role: Role;
  setRole: (role: Role) => void;
  user: AuthUser | null;
  isAuthenticated: boolean;
  setSession: (auth: AuthResponse) => void;
  logout: () => void;
  selected: string[];
  setSelected: (ids: string[]) => void;
  busyTimes: BusyTime[];
  setBusyTimes: (times: BusyTime[]) => void;
  preferences: Preferences;
  setPreferences: (preferences: Preferences) => void;
  personal: Timetable | null;
  setPersonal: (timetable: Timetable | null) => void;
  welcomeOpen: boolean;
  setWelcomeOpen: (open: boolean) => void;
  dismissWelcome: () => void;
}

const AppContext = createContext<AppContextValue | null>(null);

function StateProvider({ children }: { children: ReactNode }) {
  const [locale, updateLocale] = useState<Locale>("ar");
  const [role, updateRole] = useState<Role>("student");
  const [user, setUser] = useState<AuthUser | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [busyTimes, setBusyTimes] = useState<BusyTime[]>([]);
  const [preferences, setPreferences] = useState<Preferences>({
    fewerDays: false,
    noGaps: false,
    noEarlyLectures: false,
  });
  const [personal, setPersonal] = useState<Timetable | null>(null);
  const [welcomeOpen, setWelcomeOpen] = useState(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("timetable.locale");
      if (saved === "en" || saved === "ar") updateLocale(saved);
      if (!localStorage.getItem("timetable.welcome")) setWelcomeOpen(true);
    } catch {
      /* Storage can be unavailable in private browsing. */
    }
  }, []);

  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = locale === "ar" ? "rtl" : "ltr";
  }, [locale]);

  const setLocale = (next: Locale) => {
    updateLocale(next);
    try {
      localStorage.setItem("timetable.locale", next);
    } catch {
      /* Session preference still works. */
    }
  };

  const dismissWelcome = () => {
    setWelcomeOpen(false);
    try {
      localStorage.setItem("timetable.welcome", "1");
    } catch {
      /* Welcome can be dismissed without storage. */
    }
  };

  const setSession = (auth: AuthResponse) => {
    setAuthToken(auth.token);
    setUser(auth.user);
    updateRole(auth.user.role);
  };

  const setRole = (nextRole: Role) => {
    if (!user) updateRole(nextRole);
  };

  const logout = () => {
    setAuthToken(null);
    setUser(null);
    updateRole("student");
  };

  const t = (key: MessageKey) => (locale === "ar" ? ar : en)[key];

  return (
    <AppContext.Provider
      value={{
        locale,
        setLocale,
        t,
        role,
        setRole,
        user,
        isAuthenticated: user !== null,
        setSession,
        logout,
        selected,
        setSelected,
        busyTimes,
        setBusyTimes,
        preferences,
        setPreferences,
        personal,
        setPersonal,
        welcomeOpen,
        setWelcomeOpen,
        dismissWelcome,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function AppProvider({ children }: { children: ReactNode }) {
  return (
    <ThemeProvider attribute="class" defaultTheme="light" enableSystem={false}>
      <StateProvider>{children}</StateProvider>
    </ThemeProvider>
  );
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("AppProvider is required");
  return ctx;
}

export function useAuth() {
  const { role, setRole, user, isAuthenticated, setSession, logout } = useApp();
  return { role, setRole, user, isAuthenticated, setSession, logout };
}

export function useErrorText(): (error: unknown) => string {
  const { t } = useApp();
  return (error: unknown) => {
    if (!(error instanceof ApiError)) return t("errorDescription");
    if ((error.status === 400 || error.status === 422) && error.detail.trim()) {
      return error.detail;
    }
    switch (error.status) {
      case 0:
        return t("connectionBody");
      case 400:
        return t("error400");
      case 401:
      case 403:
        return t("error401");
      case 404:
        return t("error404");
      case 408:
        return t("error408");
      case 422:
        return t("error422");
      default:
        return t("error500");
    }
  };
}

export { useTheme };