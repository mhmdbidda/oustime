'use client';

import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from 'next-themes';
import { DirectionProvider } from '@radix-ui/react-direction';

type ProvidersProps = {
  children: React.ReactNode;
  dir: 'ltr' | 'rtl';
  defaultTheme?: string;
};

export function Providers({ children, dir, defaultTheme = 'system' }: ProvidersProps) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            refetchOnWindowFocus: false,
            retry: 1,
          },
        },
      }),
  );

  return (
    <ThemeProvider
      attribute="class"
      defaultTheme={defaultTheme}
      enableSystem
      disableTransitionOnChange
    >
      <DirectionProvider dir={dir}>
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
      </DirectionProvider>
    </ThemeProvider>
  );
}
