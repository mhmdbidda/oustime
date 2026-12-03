"use client";

import Link from "next/link";
import {
  ArrowRight,
  CalendarCheck2,
  DoorOpen,
  Grip,
  Languages,
  Sparkles,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useApp } from "@/hooks/use-app";

const PREVIEW_DAYS = [
  {
    dayKey: "day0" as const,
    items: [
      { code: "CS201", room: "Hall A-102", doctor: "Dr. Karim", color: 0 },
      { code: "MATH104", room: "Hall B-201", doctor: "Dr. Salma", color: 3 },
    ],
  },
  {
    dayKey: "day2" as const,
    items: [
      { code: "CS305", room: "Lab C-14", doctor: "Dr. Tarek", color: 1 },
      { code: "AI402", room: "Hall A-105", doctor: "Dr. Nadia", color: 4 },
    ],
  },
  {
    dayKey: "day4" as const,
    items: [
      { code: "SE310", room: "Lab B-08", doctor: "Dr. Omar", color: 2 },
      { code: "DB215", room: "Hall C-101", doctor: "Dr. Huda", color: 5 },
    ],
  },
];

export function LandingPage() {
  const { t, isAuthenticated } = useApp();

  const features = [
    { icon: CalendarCheck2, title: t("featureClashTitle"), body: t("featureClashBody") },
    { icon: DoorOpen, title: t("featureRoomsTitle"), body: t("featureRoomsBody") },
    { icon: Grip, title: t("featureDragTitle"), body: t("featureDragBody") },
    { icon: Languages, title: t("featureBilingualTitle"), body: t("featureBilingualBody") },
  ];

  const steps = [
    { num: "1", title: t("step1Title"), body: t("step1Body") },
    { num: "2", title: t("step2Title"), body: t("step2Body") },
    { num: "3", title: t("step3Title"), body: t("step3Body") },
  ];

  return (
    <div className="landing-shell">
      <section className="landing-hero">
        <div>
          <span className="landing-eyebrow">
            <Sparkles size={14} />
            {t("landingEyebrow")}
          </span>
          <h1>{t("landingTitle")}</h1>
          <p className="landing-lead">{t("landingSubtitle")}</p>
          <div className="landing-cta-row">
            {isAuthenticated ? (
              <Button asChild>
                <Link href="/data">
                  {t("openWorkspace")}
                  <ArrowRight className="rtl:rotate-180" />
                </Link>
              </Button>
            ) : (
              <>
                <Button asChild>
                  <Link href="/auth?mode=signup">
                    {t("landingPrimaryCta")}
                    <ArrowRight className="rtl:rotate-180" />
                  </Link>
                </Button>
                <Button variant="outline" asChild>
                  <Link href="/data">{t("landingSecondaryCta")}</Link>
                </Button>
              </>
            )}
          </div>
        </div>

        <div className="landing-preview" aria-label={t("landingPreviewLabel")}>
          <div className="landing-preview-bar">
            <span>{t("landingPreviewLabel")}</span>
            <span className="status-chip">{t("allowed")}</span>
          </div>
          <div className="landing-preview-grid">
            {PREVIEW_DAYS.map((col) => (
              <div className="landing-preview-col" key={col.dayKey}>
                <span className="landing-preview-day">{t(col.dayKey)}</span>
                {col.items.map((item) => (
                  <div className="lecture-card" data-color={item.color} key={item.code}>
                    <span className="lecture-content">
                      <strong>
                        <bdi>{item.code}</bdi>
                      </strong>
                      <span>{item.room}</span>
                      <small>{item.doctor}</small>
                    </span>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      </section>

      <section>
        <div className="landing-section-head">
          <h2>{t("landingFeaturesTitle")}</h2>
          <p>{t("landingFeaturesSubtitle")}</p>
        </div>
        <div className="landing-features">
          {features.map(({ icon: Icon, title, body }) => (
            <article className="landing-feature" key={title}>
              <span className="landing-feature-icon" aria-hidden="true">
                <Icon size={20} />
              </span>
              <h3>{title}</h3>
              <p>{body}</p>
            </article>
          ))}
        </div>
      </section>

      <section>
        <div className="landing-section-head">
          <h2>{t("landingStepsTitle")}</h2>
        </div>
        <div className="landing-steps">
          {steps.map((step) => (
            <article className="landing-step" key={step.num}>
              <span className="landing-step-num" aria-hidden="true">
                {step.num}
              </span>
              <h3>{step.title}</h3>
              <p>{step.body}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="landing-cta-band">
        <div>
          <h2>{t("landingCtaTitle")}</h2>
          <p>{t("landingCtaBody")}</p>
        </div>
        <div className="landing-cta-row">
          <Button asChild>
            <Link href="/auth?mode=login">
              {t("signIn")}
            </Link>
          </Button>
          <Button variant="outline" asChild>
            <Link href="/data">{t("openWorkspace")}</Link>
          </Button>
        </div>
      </section>
    </div>
  );
}