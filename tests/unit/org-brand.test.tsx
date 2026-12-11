import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { localizedOrgName, orgInitials, resolveOrgBrand } from '@/lib/brand';
import { OrgBrand } from '@/components/org-brand';

describe('localizedOrgName', () => {
  it('uses the Arabic name in Arabic when available', () => {
    const org = { name: 'King Fahd University', nameAr: 'جامعة الملك فهد' };
    expect(localizedOrgName(org, 'ar')).toBe('جامعة الملك فهد');
    expect(localizedOrgName(org, 'en')).toBe('King Fahd University');
  });

  it('falls back to the latin name when no Arabic name exists', () => {
    expect(localizedOrgName({ name: 'Example University', nameAr: null }, 'ar')).toBe(
      'Example University',
    );
    expect(localizedOrgName({ name: 'Example University', nameAr: '  ' }, 'ar')).toBe(
      'Example University',
    );
  });
});

describe('orgInitials', () => {
  it('uses the first and last word initials for latin names', () => {
    expect(orgInitials({ name: 'King Fahd University' }, 'en')).toBe('KU');
    expect(orgInitials({ name: 'Example University' }, 'en')).toBe('EU');
  });

  it('uses the first two characters for single-word names', () => {
    expect(orgInitials({ name: 'Oustime' }, 'en')).toBe('OU');
  });

  it('keeps arabic initials as whole code points', () => {
    expect(
      orgInitials({ name: 'King Fahd University', nameAr: 'جامعة الملك فهد' }, 'ar'),
    ).toBe('جف');
    expect(orgInitials({ name: 'جامعة', nameAr: null }, 'ar')).toBe('جا');
  });

  it('returns a placeholder for empty names', () => {
    expect(orgInitials({ name: '' }, 'en')).toBe('?');
    expect(orgInitials({ name: '   ' }, 'en')).toBe('?');
  });
});

describe('resolveOrgBrand', () => {
  it('prefers the logo image when a usable url exists', () => {
    const brand = resolveOrgBrand(
      { name: 'Example University', logoUrl: 'https://cdn.example.com/logo.png' },
      'en',
    );
    expect(brand.hasLogo).toBe(true);
    expect(brand.logoUrl).toBe('https://cdn.example.com/logo.png');
    expect(brand.displayName).toBe('Example University');
    expect(brand.initials).toBe('EU');
  });

  it('falls back to the initials tile without a logo', () => {
    const brand = resolveOrgBrand({ name: 'Example University', logoUrl: null }, 'en');
    expect(brand.hasLogo).toBe(false);
    expect(brand.logoUrl).toBeNull();
    expect(brand.initials).toBe('EU');
  });

  it('treats a blank logo url as no logo', () => {
    const brand = resolveOrgBrand({ name: 'Example University', logoUrl: '  ' }, 'en');
    expect(brand.hasLogo).toBe(false);
  });

  it('resolves the arabic display name and initials together', () => {
    const brand = resolveOrgBrand(
      { name: 'King Fahd University', nameAr: 'جامعة الملك فهد', logoUrl: null },
      'ar',
    );
    expect(brand.displayName).toBe('جامعة الملك فهد');
    expect(brand.initials).toBe('جف');
  });
});

describe('OrgBrand component', () => {
  it('renders the initials tile when there is no logo', () => {
    render(
      <OrgBrand
        organization={{ name: 'King Fahd University', nameAr: 'جامعة الملك فهد' }}
        locale="ar"
      />,
    );

    expect(screen.getByText('جف')).toBeInTheDocument();
    expect(screen.getByText('جامعة الملك فهد')).toBeInTheDocument();
  });

  it('renders the logo image when a logo url is present', () => {
    const { container } = render(
      <OrgBrand
        organization={{
          name: 'Example University',
          logoUrl: 'https://cdn.example.com/logo.png',
        }}
        locale="en"
      />,
    );

    const image = container.querySelector('img');
    expect(image?.getAttribute('src')).toContain('logo.png');
    expect(screen.getByText('Example University')).toBeInTheDocument();
    expect(screen.queryByText('EU')).not.toBeInTheDocument();
  });

  it('can render the tile without the visible name', () => {
    render(
      <OrgBrand organization={{ name: 'Example University' }} locale="en" showName={false} />,
    );

    expect(screen.getByText('EU')).toBeInTheDocument();
    expect(screen.getByText('Example University')).toHaveClass('sr-only');
  });
});
