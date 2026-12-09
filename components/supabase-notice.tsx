import { getTranslations } from 'next-intl/server';
import { Database } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';

export async function SupabaseNotice() {
  const t = await getTranslations('Errors');

  return (
    <Alert variant="warning" className="text-start">
      <Database />
      <AlertTitle>{t('supabaseTitle')}</AlertTitle>
      <AlertDescription>
        <p>{t('supabaseDescription')}</p>
        <p className="mt-1 text-xs">{t('supabaseDocs')}</p>
      </AlertDescription>
    </Alert>
  );
}
