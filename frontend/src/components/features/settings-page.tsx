"use client";

import { Moon, RotateCcw, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useApp, useTheme } from "@/hooks/use-app";
import { API_BASE_URL } from "@/lib/api";

export function SettingsPage() {
  const { t, locale, setLocale, setWelcomeOpen } = useApp();
  const { theme, setTheme } = useTheme();

  return (
    <>
      <div className="page-heading">
        <h1>{t("settings")}</h1>
      </div>
      <section className="settings-section">
        <h2>{t("appearance")}</h2>
        <div className="settings-row">
          <div>
            <h3>{t("theme")}</h3>
            <p>{t("savedLocally")}</p>
          </div>
          <div className="segmented">
            {(["light", "dark"] as const).map((value) => (
              <Button
                key={value}
                variant="segment"
                data-active={theme === value}
                aria-pressed={theme === value}
                onClick={() => setTheme(value)}
              >
                {value === "light" ? <Sun /> : <Moon />}
                {t(value)}
              </Button>
            ))}
          </div>
        </div>
        <div className="settings-row">
          <h3>{t("language")}</h3>
          <div className="segmented">
            <Button
              variant="segment"
              data-active={locale === "ar"}
              aria-pressed={locale === "ar"}
              onClick={() => setLocale("ar")}
            >
              {t("langArabic")}
            </Button>
            <Button
              variant="segment"
              data-active={locale === "en"}
              aria-pressed={locale === "en"}
              onClick={() => setLocale("en")}
            >
              {t("langEnglish")}
            </Button>
          </div>
        </div>
      </section>
      <section className="settings-section">
        <h2>{t("welcome")}</h2>
        <div className="settings-row">
          <span>{t("welcomeTitle")}</span>
          <Button variant="outline" onClick={() => setWelcomeOpen(true)}>
            <RotateCcw />
            {t("showAgain")}
          </Button>
        </div>
      </section>
      <section className="settings-section">
        <h2>{t("connection")}</h2>
        <div className="settings-row">
          <h3>{t("apiUrl")}</h3>
          <span className="api-address">{API_BASE_URL}</span>
        </div>
      </section>
      <section className="settings-section">
        <h2>{t("security")}</h2>
        <p className="text-muted-foreground">{t("roleNote")}</p>
      </section>
    </>
  );
}