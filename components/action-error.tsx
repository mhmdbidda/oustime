'use client';

import { AlertCircle } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { useErrorMessage } from '@/lib/hooks/use-error-message';

export function ActionError({ code }: { code?: string }) {
  const errorMessage = useErrorMessage();

  if (!code) {
    return null;
  }

  return (
    <Alert variant="destructive" className="text-sm">
      <AlertCircle />
      <AlertDescription>{errorMessage(code)}</AlertDescription>
    </Alert>
  );
}
