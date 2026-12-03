import { Suspense } from "react";
import { pageMeta } from "@/lib/meta";
import { RoomsRoute } from "./rooms-route";

export const metadata = pageMeta(
  "Free halls and labs",
  "Find available lecture halls and laboratories for any day and time in the academic week.",
);

export default function Page() {
  return (
    <Suspense>
      <RoomsRoute />
    </Suspense>
  );
}
