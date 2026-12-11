import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  ORG_LOGO_BUCKET,
  orgLogoPathFromUrl,
  orgLogoStoragePath,
  validateOrgLogoBytes,
  type OrgLogoMimeType,
  type OrgLogoValidationCode,
} from '@/lib/organization-logo';

/**
 * Read a logo File from form data and validate its metadata and bytes on
 * the server. Returns `{ file: null }` when no file was submitted, a
 * validation-message key when the upload is unacceptable, or the file
 * plus its sniffed mime type when it may be stored.
 */
export async function readOrgLogoUpload(
  formData: FormData,
): Promise<
  | { status: 'none' }
  | { status: 'invalid'; code: OrgLogoValidationCode }
  | { status: 'ok'; file: File; mime: OrgLogoMimeType }
> {
  const value = formData.get('logo');

  if (!(value instanceof File) || value.size === 0) {
    return { status: 'none' };
  }

  const bytes = new Uint8Array(await value.arrayBuffer());
  const issue = validateOrgLogoBytes(
    { name: value.name, type: value.type, size: value.size },
    bytes,
  );

  if (issue) {
    return { status: 'invalid', code: issue };
  }

  return { status: 'ok', file: value, mime: value.type as OrgLogoMimeType };
}

/** Upload a validated logo and return its public URL. */
export async function uploadOrgLogo(
  supabase: SupabaseClient,
  organizationId: string,
  file: File,
  mime: OrgLogoMimeType,
): Promise<string | null> {
  const path = orgLogoStoragePath(organizationId, mime);
  const { error } = await supabase.storage.from(ORG_LOGO_BUCKET).upload(path, file, {
    contentType: mime,
    upsert: false,
  });

  if (error) {
    return null;
  }

  return supabase.storage.from(ORG_LOGO_BUCKET).getPublicUrl(path).data.publicUrl;
}

/** Best-effort removal of the object behind a stored logo URL. */
export async function removeOrgLogoObject(
  supabase: SupabaseClient,
  logoUrl: string | null | undefined,
): Promise<void> {
  const path = orgLogoPathFromUrl(logoUrl);
  if (!path) {
    return;
  }

  await supabase.storage.from(ORG_LOGO_BUCKET).remove([path]).catch(() => undefined);
}
