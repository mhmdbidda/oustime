import { Suspense } from "react";
import { pageMeta } from "@/lib/meta";
import { AuthRoute } from "./auth-route";

export const metadata = pageMeta(
  "Sign in or create account",
  "Sign in or register for Timetable Generator to manage courses, build clash-free schedules, and find free halls and labs.",
);

export default function Page() {
  return (
    <Suspense>
      <AuthRoute />
    </Suspense>
  );
}
