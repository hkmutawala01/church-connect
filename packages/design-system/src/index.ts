/** Design token constants for JS consumers (charts, canvas, mobile). */

export const DEFAULT_BRAND = {
  primary: '#14213D',
  secondary: '#1D3557',
  accent: '#FCA311',
} as const;

export interface TenantBrand {
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
}

/** CSS custom properties applied to a subtree to brand it for a tenant. */
export function brandStyle(brand: TenantBrand | null | undefined): Record<string, string> {
  return {
    '--tenant-primary': brand?.primaryColor ?? DEFAULT_BRAND.primary,
    '--tenant-secondary': brand?.secondaryColor ?? DEFAULT_BRAND.secondary,
    '--tenant-accent': brand?.accentColor ?? DEFAULT_BRAND.accent,
  };
}

export const STATUS_COLORS: Record<string, string> = {
  active: 'var(--cc-success)',
  trialing: 'var(--cc-info)',
  past_due: 'var(--cc-warning)',
  cancelled: 'var(--cc-danger)',
  pending: 'var(--cc-warning)',
  suspended: 'var(--cc-danger)',
  inactive: 'var(--cc-text-subtle)',
  transferred: 'var(--cc-info)',
};

/** Chart palette derived from the brand (used by analytics later). */
export function chartPalette(brand: TenantBrand | null | undefined): string[] {
  const b: TenantBrand = brand ?? {
    primaryColor: DEFAULT_BRAND.primary,
    secondaryColor: DEFAULT_BRAND.secondary,
    accentColor: DEFAULT_BRAND.accent,
  };
  return [b.primaryColor, b.accentColor, b.secondaryColor, '#94a3b8', '#34d399', '#f87171'];
}
