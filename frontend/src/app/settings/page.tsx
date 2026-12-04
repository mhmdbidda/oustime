import { SettingsPage } from "@/components/features/settings-page";
import { pageMeta } from "@/lib/meta";

export const metadata = pageMeta(
  "Timetable settings",
  "Choose your timetable appearance and language.",
);

export default function Page() {
  return <SettingsPage />;
}
