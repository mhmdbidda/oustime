import { TimetablePage } from "@/components/features/timetable-page";
import { pageMeta } from "@/lib/meta";

export const metadata = pageMeta(
  "Lecture timetable",
  "Generate clash-free timetable options, view your weekly lectures and manage the master academic schedule.",
);

export default function Page() {
  return <TimetablePage />;
}
