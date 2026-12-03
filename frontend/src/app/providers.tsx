"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { AppShell } from "@/components/features/app-shell";
import { Toaster } from "@/components/ui/sonner";
import { AppProvider } from "@/hooks/use-app";

export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(() => new QueryClient());
  return (
    <QueryClientProvider client={queryClient}>
      <AppProvider>
        <AppShell>{children}</AppShell>
        <Toaster />
      </AppProvider>
    </QueryClientProvider>
  );
}
