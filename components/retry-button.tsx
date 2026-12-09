'use client';

import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { RotateCw } from 'lucide-react';
import { Button, type ButtonProps } from '@/components/ui/button';

type RetryButtonProps = {
  label: string;
  variant?: ButtonProps['variant'];
  className?: string;
};

export function RetryButton({ label, variant = 'outline', className }: RetryButtonProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <Button
      type="button"
      variant={variant}
      className={className}
      disabled={pending}
      onClick={() => startTransition(() => router.refresh())}
    >
      <RotateCw className={pending ? 'size-4 animate-spin' : 'size-4'} />
      {label}
    </Button>
  );
}
