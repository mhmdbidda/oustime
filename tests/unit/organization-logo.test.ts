import { describe, expect, it } from 'vitest';
import {
  ORG_LOGO_MAX_BYTES,
  isSafeSvgContent,
  orgLogoPathFromUrl,
  orgLogoStoragePath,
  sniffOrgLogo,
  validateOrgLogoBytes,
  validateOrgLogoMeta,
} from '@/lib/organization-logo';

const orgId = 'a0000000-0000-4000-8000-000000000001';

function pngBytes(): Uint8Array {
  return new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01]);
}

function jpegBytes(): Uint8Array {
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
}

function webpBytes(): Uint8Array {
  return new Uint8Array([
    0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
  ]);
}

describe('validateOrgLogoMeta', () => {
  it('accepts png, jpg, webp, and svg within 2 MB', () => {
    expect(
      validateOrgLogoMeta({ name: 'logo.png', type: 'image/png', size: 1024 }),
    ).toBeNull();
    expect(
      validateOrgLogoMeta({ name: 'logo.JPG', type: 'image/jpeg', size: ORG_LOGO_MAX_BYTES }),
    ).toBeNull();
    expect(
      validateOrgLogoMeta({ name: 'logo.webp', type: 'image/webp', size: 2048 }),
    ).toBeNull();
    expect(
      validateOrgLogoMeta({ name: 'logo.svg', type: 'image/svg+xml', size: 2048 }),
    ).toBeNull();
  });

  it('rejects files over 2 MB', () => {
    expect(
      validateOrgLogoMeta({
        name: 'logo.png',
        type: 'image/png',
        size: ORG_LOGO_MAX_BYTES + 1,
      }),
    ).toBe('logoTooLarge');
  });

  it('rejects empty files', () => {
    expect(validateOrgLogoMeta({ name: 'logo.png', type: 'image/png', size: 0 })).toBe(
      'logoEmpty',
    );
  });

  it('rejects unsupported mime types', () => {
    expect(
      validateOrgLogoMeta({ name: 'logo.gif', type: 'image/gif', size: 1024 }),
    ).toBe('logoInvalidType');
    expect(
      validateOrgLogoMeta({ name: 'logo.png', type: 'application/octet-stream', size: 1024 }),
    ).toBe('logoInvalidType');
  });

  it('rejects extension/mime mismatches', () => {
    expect(
      validateOrgLogoMeta({ name: 'logo.png', type: 'image/jpeg', size: 1024 }),
    ).toBe('logoInvalidType');
    expect(validateOrgLogoMeta({ name: 'logo', type: 'image/png', size: 1024 })).toBe(
      'logoInvalidType',
    );
  });
});

describe('sniffOrgLogo', () => {
  it('detects raster formats from magic bytes', () => {
    expect(sniffOrgLogo(pngBytes())).toBe('image/png');
    expect(sniffOrgLogo(jpegBytes())).toBe('image/jpeg');
    expect(sniffOrgLogo(webpBytes())).toBe('image/webp');
  });

  it('detects a plain svg document', () => {
    const svg = new TextEncoder().encode(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>',
    );
    expect(sniffOrgLogo(svg)).toBe('image/svg+xml');
  });

  it('accepts an svg with an xml prolog', () => {
    const svg = new TextEncoder().encode(
      '<?xml version="1.0"?>\n<svg viewBox="0 0 10 10"></svg>',
    );
    expect(sniffOrgLogo(svg)).toBe('image/svg+xml');
  });

  it('rejects svg active content', () => {
    const evil = new TextEncoder().encode(
      '<svg><script>alert(1)</script><rect onload="x()"/></svg>',
    );
    expect(sniffOrgLogo(evil)).toBeNull();
    expect(isSafeSvgContent('<svg><a href="javascript:alert(1)"><rect/></a></svg>')).toBe(false);
    expect(isSafeSvgContent('<svg><foreignObject/></svg>')).toBe(false);
  });

  it('rejects unknown bytes', () => {
    expect(sniffOrgLogo(new Uint8Array([1, 2, 3, 4]))).toBeNull();
    expect(sniffOrgLogo(new Uint8Array([]))).toBeNull();
  });
});

describe('validateOrgLogoBytes', () => {
  it('requires the sniffed type to match the declared mime type', () => {
    expect(
      validateOrgLogoBytes({ name: 'logo.png', type: 'image/png', size: pngBytes().length }, pngBytes()),
    ).toBeNull();
    expect(
      validateOrgLogoBytes({ name: 'logo.png', type: 'image/png', size: jpegBytes().length }, jpegBytes()),
    ).toBe('logoInvalidType');
  });

  it('rejects unsafe svg even with matching metadata', () => {
    const bytes = new TextEncoder().encode('<svg><script>x</script></svg>');
    expect(
      validateOrgLogoBytes(
        { name: 'logo.svg', type: 'image/svg+xml', size: bytes.length },
        bytes,
      ),
    ).toBe('logoInvalidType');
  });
});

describe('org logo storage paths', () => {
  it('places objects under the organization folder for RLS', () => {
    const path = orgLogoStoragePath(orgId, 'image/png');
    expect(path.startsWith(`${orgId}/logo-`)).toBe(true);
    expect(path.endsWith('.png')).toBe(true);
    expect(orgLogoStoragePath(orgId, 'image/svg+xml')).toMatch(/^[0-9a-f-]+\/logo-[0-9a-f-]+\.svg$/);
  });

  it('extracts the object path from a public url', () => {
    const path = orgLogoStoragePath(orgId, 'image/webp');
    const url = `https://example.supabase.co/storage/v1/object/public/organization-logos/${path}?v=1`;
    expect(orgLogoPathFromUrl(url)).toBe(path);
    expect(orgLogoPathFromUrl('https://example.com/other.png')).toBeNull();
    expect(orgLogoPathFromUrl(null)).toBeNull();
  });
});
