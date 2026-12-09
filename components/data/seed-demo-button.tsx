'use client';

import { useActionState, useEffect, useRef } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import { toast } from 'sonner';
import { seedDemoAction, type SeedActionState } from '@/lib/actions/data';
import { Button } from '@/components/ui/button';
import { ActionError } from '@/components/action-error';

const initialState: SeedActionState = { status: 'idle' };

export function SeedDemoButton({ canEdit }: { canEdit: boolean }) {
  const t = useTranslations('Data');
  const locale = useLocale();
  const router = useRouter();
  const [state, formAction, pending] = useActionState<SeedActionState, FormData>(
    seedDemoAction,
    initialState,
  );
  const handled = useRef(false);

  useEffect(() => {
    if (state.status === 'success' && !handled.current) {
      handled.current = true;
      toast.success(t('seed.done', { count: state.count ?? 0 }));
      router.refresh();
    }
  }, [state.status, state.count, router, t]);

  if (!canEdit) {
    return null;
  }

  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="locale" value={locale} />
      {state.status === 'error' ? <ActionError code={state.code} /> : null}
      <Button type="submit" disabled={pending} className="w-full sm:w-auto">
        {pending ? t('overview.seeding') : t('overview.seedAction')}
      </Button>
    </form>
  );
}
