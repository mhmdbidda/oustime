'use client';

import { useActionState, useEffect, useRef } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import { toast } from 'sonner';
import { seedDemoAction, seedDemoExamAction, type SeedActionState } from '@/lib/actions/data';
import { Button } from '@/components/ui/button';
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
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="locale" value={locale} />
      {state.status === 'error' ? <ActionError code={state.code} /> : null}
      <Button type="submit" disabled={pending} className="w-full sm:w-auto">
        {pending
          ? examOnly
            ? t('overview.seedingExam')
            : t('overview.seeding')
          : examOnly
            ? t('overview.seedExamAction')
            : t('overview.seedAction')}
      </Button>
    </form>
  );
}
