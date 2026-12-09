'use client';

import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Copy } from 'lucide-react';
import { Button, type ButtonProps } from '@/components/ui/button';

type CopyButtonProps = {
  value: string;
  label: string;
  copiedMessage?: string;
  variant?: ButtonProps['variant'];
  size?: ButtonProps['size'];
  className?: string;
  iconOnly?: boolean;
};

export function CopyButton({
  value,
  label,
  copiedMessage,
  variant = 'outline',
  size = 'sm',
  className,
  iconOnly = false,
}: CopyButtonProps) {
  const t = useTranslations('Common');
  const errors = useTranslations('Auth.errors');

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(copiedMessage ?? t('copied'));
    } catch {
      toast.error(errors('generic'));
    }
  }

  return (
    <Button
      type="button"
      variant={variant}
      size={iconOnly ? 'icon' : size}
      className={className}
      onClick={handleCopy}
      aria-label={iconOnly ? label : undefined}
    >
      <Copy className="size-4" />
      {iconOnly ? null : label}
    </Button>
  );
}
