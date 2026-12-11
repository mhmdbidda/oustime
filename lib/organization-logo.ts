/**
 * Organization logo validation (pure, shared by client and server).
 *
 * Accepted uploads: PNG, JPG, WebP, or SVG up to 2 MB. The server action
 * additionally sniffs the actual bytes (magic numbers / SVG safety) via
 * `sniffOrgLogo` before anything reaches storage; this module validates
 * the declared metadata so the client can give instant feedback and the
 * server schema stays a plain zod-checkable value. All issue messages
 * are validation-message keys (see lib/validation-messages.ts).
 */

export const ORG_LOGO_BUCKET = 'organization-logos';

export const ORG_LOGO_MAX_BYTES = 2 * 1024 * 1024;

export const ORG_LOGO_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/svg+xml',
] as const;

export type OrgLogoMimeType = (typeof ORG_LOGO_MIME_TYPES)[number];

const MIME_TO_EXTENSION: Record<OrgLogoMimeType, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
};

const EXTENSION_TO_MIME: Record<string, OrgLogoMimeType> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  svg: 'image/svg+xml',
};

export interface OrgLogoFileMeta {
  name: string;
  type: string;
  size: number;
}

export type OrgLogoValidationCode = 'logoTooLarge' | 'logoInvalidType' | 'logoEmpty';

export function isOrgLogoMimeType(value: string): value is OrgLogoMimeType {
  return (ORG_LOGO_MIME_TYPES as readonly string[]).includes(value);
}

export function orgLogoExtensionForMime(mime: OrgLogoMimeType): string {
  return MIME_TO_EXTENSION[mime];
}

/**
 * Validate declared file metadata. Returns a validation-message key for
 * the first problem found, or null when the file metadata is acceptable.
 */
export function validateOrgLogoMeta(file: OrgLogoFileMeta): OrgLogoValidationCode | null {
  if (!Number.isFinite(file.size) || file.size <= 0) {
    return 'logoEmpty';
  }

  if (file.size > ORG_LOGO_MAX_BYTES) {
    return 'logoTooLarge';
  }

  if (!isOrgLogoMimeType(file.type)) {
    return 'logoInvalidType';
  }

  const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
  const expectedMime = EXTENSION_TO_MIME[extension];
  if (!expectedMime || expectedMime !== file.type) {
    return 'logoInvalidType';
  }

  return null;
}

/**
 * Storage object path for an organization's logo. The first folder must
 * be the organization id because the storage RLS policies key on it
 * (`organization-logos` bucket, admin-only writes).
 */
export function orgLogoStoragePath(organizationId: string, mime: OrgLogoMimeType): string {
  const extension = MIME_TO_EXTENSION[mime];
  const unique = globalThis.crypto?.randomUUID
    ? globalThis.crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `${organizationId}/logo-${unique}.${extension}`;
}

/** Extract the in-bucket object path from a stored logo public URL. */
export function orgLogoPathFromUrl(logoUrl: string | null | undefined): string | null {
  if (!logoUrl) {
    return null;
  }

  const marker = `/${ORG_LOGO_BUCKET}/`;
  const index = logoUrl.indexOf(marker);
  if (index < 0) {
    return null;
  }

  const path = logoUrl.slice(index + marker.length).split(/[?#]/)[0] ?? '';
  const decoded = safeDecode(path);
  return decoded.length > 0 ? decoded : null;
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function hasBytes(bytes: Uint8Array, offset: number, expected: readonly number[]): boolean {
  return expected.every((byte, index) => bytes[offset + index] === byte);
}

function textPrefix(bytes: Uint8Array): string {
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(0, 4096));
}

/**
 * SVG safety: reject embedded scripts, event handlers, javascript: URLs,
 * and foreignObject payloads. Logos are rendered through next/image and
 * may be drawn to canvas; active content must never pass validation.
 */
export function isSafeSvgContent(content: string): boolean {
  const normalized = content.toLowerCase();
  if (normalized.includes('<script')) return false;
  if (normalized.includes('<foreignobject')) return false;
  if (normalized.includes('javascript:')) return false;
  if (/<\s*[a-z][^>]*\son[a-z]+\s*=/.test(normalized)) return false;
  if (/<\s*(iframe|object|embed|form)\b/.test(normalized)) return false;
  return true;
}

export function hasSvgRoot(content: string): boolean {
  const withoutBom = content.replace(/^\uFEFF/, '').trimStart();
  const withoutProlog = withoutBom
    .replace(/^<\?xml[\s\S]*?\?>/, '')
    .trimStart()
    .replace(/^<!doctype[^>]*>/i, '')
    .trimStart();
  return withoutProlog.toLowerCase().startsWith('<svg');
}

/**
 * Sniff the actual uploaded bytes. Returns the detected mime type, or
 * null when the bytes are not an acceptable logo (including unsafe SVG).
 * This is the server-side ground truth; declared metadata is not trusted.
 */
export function sniffOrgLogo(bytes: Uint8Array): OrgLogoMimeType | null {
  if (bytes.length === 0) {
    return null;
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (hasBytes(bytes, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return 'image/png';
  }

  // JPEG: FF D8 FF
  if (hasBytes(bytes, 0, [0xff, 0xd8, 0xff])) {
    return 'image/jpeg';
  }

  // WebP: RIFF....WEBP
  if (
    hasBytes(bytes, 0, [0x52, 0x49, 0x46, 0x46]) &&
    hasBytes(bytes, 8, [0x57, 0x45, 0x42, 0x50])
  ) {
    return 'image/webp';
  }

  const text = textPrefix(bytes);
  if (hasSvgRoot(text) && isSafeSvgContent(text)) {
    return 'image/svg+xml';
  }

  return null;
}

/**
 * Full server-side validation of an uploaded file: metadata plus byte
 * sniffing. Returns a validation-message key on failure, null on success.
 */
export function validateOrgLogoBytes(file: OrgLogoFileMeta, bytes: Uint8Array): OrgLogoValidationCode | null {
  const metaIssue = validateOrgLogoMeta(file);
  if (metaIssue) {
    return metaIssue;
  }

  if (bytes.length === 0) {
    return 'logoEmpty';
  }

  if (bytes.length > ORG_LOGO_MAX_BYTES) {
    return 'logoTooLarge';
  }

  const detected = sniffOrgLogo(bytes);
  if (!detected || detected !== file.type) {
    return 'logoInvalidType';
  }

  return null;
}
