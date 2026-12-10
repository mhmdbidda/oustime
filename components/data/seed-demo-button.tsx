'use client';

import { useActionState, useEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import { toast } from 'sonner';
import { seedDemoAction, seedDemoExamAction, type SeedActionState } from '@/lib/actions/data';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { ActionError } from '@/components/action-error';

const initialState: SeedActionState = { status: 'idle' };

export type SeedDemoVariant = 'full' | 'exam';

export function SeedDemoButton({
  canEdit,
  variant = 'full',
}: {
  canEdit: boolean;
  variant?: SeedDemoVariant;
}) {
  const t = useTranslations('Data');
  const locale = useLocale();
  const router = useRouter();
  const examOnly = variant === 'exam';
  const [confirmOpen, setConfirmOpen] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const [state, formAction, pending] = useActionState<SeedActionState, FormData>(
    examOnly ? seedDemoExamAction : seedDemoAction,
    initialState,
  );
  const handled = useRef(false);

  useEffect(() => {
    if (state.status === 'success' && !handled.current) {
      handled.current = true;
      toast.success(
        examOnly
          ? t('seed.examDone', { count: state.count ?? 0 })
          : t('seed.done', { count: state.count ?? 0 }),
      );
      router.refresh();
    }
  }, [state.status, state.count, router, t, examOnly]);

  if (!canEdit) {
    return null;
  }

  return (
    <div className="space-y-3">
      <form ref={formRef} action={formAction}>
        <input type="hidden" name="locale" value={locale} />
      </form>
      {state.status === 'error' ? <ActionError code={state.code} /> : null}
      <Button
        type="button"
        disabled={pending}
        className="w-full sm:w-auto"
        onClick={() => setConfirmOpen(true)}
      >
        {pending
          ? examOnly
            ? t('overview.seedingExam')
            : t('overview.seeding')
          : examOnly
            ? t('overview.seedExamAction')
            : t('overview.seedAction')}
      </Button>
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={examOnly ? t('overview.seedExamAction') : t('overview.seedTitle')}
        description={examOnly ? t('overview.seedExamWarning') : t('overview.seedDescription')}
        confirmLabel={examOnly ? t('overview.seedExamAction') : t('overview.seedAction')}
        pending={pending}
        onConfirm={() => {
          setConfirmOpen(false);
          formRef.current?.requestSubmit();
        }}
      />
    </div>
  );
}
