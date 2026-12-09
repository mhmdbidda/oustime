import { z } from 'zod';

const urlSchema = z.string().url();

function readUrl(value: string | undefined): string | null {
  if (!value) {
    return null;
  }

  const parsed = urlSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

const supabaseUrl = readUrl(process.env.NEXT_PUBLIC_SUPABASE_URL);
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ?? '';
const siteUrl = readUrl(process.env.NEXT_PUBLIC_SITE_URL) ?? 'http://localhost:3000';

export const env = {
  supabaseUrl: supabaseUrl ?? 'http://127.0.0.1:54321',
  supabaseAnonKey: supabaseAnonKey || 'missing-anon-key',
  siteUrl,
  isSupabaseConfigured: Boolean(supabaseUrl && supabaseAnonKey),
} as const;

export function absoluteUrl(path: string): string {
  const base = env.siteUrl.replace(/\/+$/, '');
  const suffix = path.startsWith('/') ? path : `/${path}`;
  return `${base}${suffix}`;
}
