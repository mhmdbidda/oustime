'use client';

import { useEffect, useId, useState } from 'react';
import Image from 'next/image';
import { useTranslations } from 'next-intl';
import { ImagePlus, Trash2, Undo2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { OrgBrand } from '@/components/org-brand';
import { validateOrgLogoMeta, type OrgLogoValidationCode } from '@/lib/organization-logo';
import { cn } from '@/lib/utils';

type OrgLogoUploadProps = {
  /** Live display name used for the initials preview. */
  name: string;
  nameAr?: string | null;
  locale: string;
  currentLogoUrl: string | null;
  file: File | null;
  onFileChange: (file: File | null) => void;
  remove: boolean;
  onRemoveChange: (remove: boolean) => void;
  error?: string | null;
  onError?: (code: OrgLogoValidationCode | null) => void;
};

export const ORG_LOGO_ACCEPT = 'image/png,image/jpeg,image/webp,image/svg+xml,.png,.jpg,.jpeg,.webp,.svg';

/**
 * Optional logo picker shared by onboarding and Settings → Organization.
 * The server validates the upload again (metadata, magic bytes, SVG
 * safety, 2 MB cap) before it reaches the `organization-logos` bucket;
 * this component only gives instant feedback and a live preview.
 */
export function OrgLogoUpload({
  name,
  nameAr,
  locale,
  currentLogoUrl,
  file,
  onFileChange,
  remove,
  onRemoveChange,
  error,
  onError,
}: OrgLogoUploadProps) {
  const t = useTranslations('OrgLogo');
  const validation = useTranslations('Validation');
  const inputId = useId();
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!file) {
      setPreviewUrl(null);
      return;
    }

    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const hasCurrent = Boolean(currentLogoUrl) && !remove;
  const showRemove = Boolean(file) || hasCurrent;

  function handleFile(selected: File | null) {
    if (!selected) {
      return;
    }

    const issue = validateOrgLogoMeta({
      name: selected.name,
      type: selected.type,
      size: selected.size,
    });

    if (issue) {
      onError?.(issue);
      onFileChange(null);
      return;
    }

    onError?.(null);
    onRemoveChange(false);
    onFileChange(selected);
  }

  return (
    <div className="space-y-2.5">
      <span id={`${inputId}-label`} className="text-sm font-medium leading-none">
        {t('label')}
      </span>

      <div className="flex flex-wrap items-center gap-3 rounded-2xl border bg-muted/30 p-3">
        {previewUrl ? (
          <span className="relative size-14 shrink-0 overflow-hidden rounded-xl border border-border/70 bg-white">
            <Image
              src={previewUrl}
              alt=""
              fill
              sizes="56px"
              unoptimized
              className="object-contain p-1"
            />
          </span>
        ) : (
          <OrgBrand
            organization={{ name, nameAr, logoUrl: hasCurrent ? currentLogoUrl : null }}
            locale={locale}
            size="lg"
            showName={false}
          />
        )}

        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" size="sm" asChild>
              <label htmlFor={inputId} aria-describedby={`${inputId}-hint`} className="cursor-pointer">
                <ImagePlus className="size-4" />
                {currentLogoUrl ? t('replace') : t('upload')}
              </label>
            </Button>

            {showRemove && !remove ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                onClick={() => {
                  onFileChange(null);
                  onRemoveChange(Boolean(currentLogoUrl));
                  onError?.(null);
                }}
              >
                <Trash2 className="size-4" />
                {t('remove')}
              </Button>
            ) : null}

            {remove ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => onRemoveChange(false)}
              >
                <Undo2 className="size-4 rtl:-scale-x-100" />
                {t('undoRemove')}
              </Button>
            ) : null}
          </div>

          {file ? (
            <p className="truncate text-xs text-muted-foreground" title={file.name}>
              {t('selected', { name: file.name })}
            </p>
          ) : remove ? (
            <p className="text-xs text-muted-foreground">{t('willRemove')}</p>
          ) : (
            <p className="text-xs text-muted-foreground">{t('optional')}</p>
          )}
        </div>
      </div>

      <input
        id={inputId}
        type="file"
        accept={ORG_LOGO_ACCEPT}
        aria-describedby={`${inputId}-hint`}
        aria-labelledby={`${inputId}-label`}
        className="sr-only"
        onChange={(event) => {
          handleFile(event.target.files?.[0] ?? null);
          event.target.value = '';
        }}
      />
      <p id={`${inputId}-hint`} className="text-xs leading-5 text-muted-foreground">
        {t('hint')}
      </p>
      {error ? (
        <p role="alert" className={cn('text-xs font-medium text-destructive')}>
          {validation(
            (['logoTooLarge', 'logoInvalidType', 'logoEmpty'].includes(error)
              ? error
              : 'generic') as 'logoTooLarge',
          )}
        </p>
      ) : null}
    </div>
  );
}
