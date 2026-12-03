"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { AuthPage } from "@/components/features/auth-page";

export function AuthRoute() {
  const params = useSearchParams();
  const router = useRouter();
  const mode = params.get("mode") === "signup" ? "signup" : "login";
  const redirect = params.get("redirect") ?? undefined;
  return (
    <AuthPage
      mode={mode}
      {...(redirect ? { redirectTo: redirect } : {})}
      onModeChange={(next) => {
        const q = new URLSearchParams({ mode: next });
        if (redirect) q.set("redirect", redirect);
        router.replace(`/auth?${q.toString()}`);
      }}
    />
  );
}
