import { ImportPage } from "@/components/features/import-page";
import { pageMeta } from "@/lib/meta";

export const metadata = pageMeta(
  "Import academic timetable",
  "Import PDF or image timetable documents for processing by your academic scheduling backend.",
);

export default function Page() {
  return <ImportPage />;
}
