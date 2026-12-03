"use client";

import Link from "next/link";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { useApp } from "@/hooks/use-app";

export default function ErrorPage({ error, reset }: { error: Error; reset: () => void }) {
  const { t } = useApp();
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">{t("errorTitle")}</h1>
        <p className="mt-2 text-sm text-muted-foreground">{t("errorDescription")}</p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <Button onClick={() => reset()}>{t("retry")}</Button>
          <Button variant="outline" asChild>
            <Link href="/">{t("goHome")}</Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
