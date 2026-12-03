import { SettingsPage } from "@/components/features/settings-page";
import { pageMeta } from "@/lib/meta";

export const metadata = pageMeta(
  "Timetable settings",
  "Choose your timetable appearance, Arabic or English language and review backend connection settings.",
);

export default function Page() {
  return <SettingsPage />;
}
