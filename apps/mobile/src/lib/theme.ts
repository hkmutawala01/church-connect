/**
 * Church Connect member app — design tokens.
 *
 * The shared platform identity is deep navy + warm gold (PART 10 of the
 * product spec). Once a member selects their church, tenant branding
 * (colors, name) replaces these defaults at runtime — see useTenantTheme.
 */
export const palette = {
  navy: '#14213D',
  navy2: '#1D3557',
  gold: '#FCA311',
  white: '#FFFFFF',
  grey: '#6B7280',
  greyLight: '#E5E7EB',
  danger: '#B91C1C',
  success: '#15803D',
  bg: '#F7F8FA',
  card: '#FFFFFF',
  text: '#111827',
  textMuted: '#6B7280',
};

export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 };

export const radius = { sm: 6, md: 10, lg: 16, pill: 999 };

export const typography = {
  title: { fontSize: 24, fontWeight: '700' as const, color: palette.text },
  h2: { fontSize: 18, fontWeight: '700' as const, color: palette.text },
  body: { fontSize: 15, fontWeight: '400' as const, color: palette.text },
  small: { fontSize: 13, fontWeight: '400' as const, color: palette.textMuted },
};

/** Tenant branding applied over the defaults once a church is selected. */
export interface TenantTheme {
  primary: string;
  accent: string;
  churchName: string;
}

export const defaultTheme: TenantTheme = {
  primary: palette.navy,
  accent: palette.gold,
  churchName: 'Church Connect',
};
