import { Suspense } from "react";
import { pageMeta } from "@/lib/meta";
import { DataRoute } from "./data-route";

export const metadata = pageMeta(
  "Academic data",
  "Select your courses and manage academic data, availability and scheduling preferences in Arabic or English.",
);

export default function Page() {
  return (
    <Suspense>
      <DataRoute />
    </Suspense>
  );
}
