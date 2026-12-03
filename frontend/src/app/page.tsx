import { LandingPage } from "@/components/features/landing-page";
import { pageMeta } from "@/lib/meta";

export const metadata = pageMeta(
  "Clash-free university schedules",
  "Generate conflict-free academic timetables, manage faculty schedules, and find free halls and labs in Arabic and English.",
);

export default function Page() {
  return <LandingPage />;
}
