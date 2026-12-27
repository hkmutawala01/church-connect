/**
 * Tenant resolution for the public website.
 *
 * In production each church serves its own domain (tenant_domains); the
 * resolver maps the request host to a tenant. In development a default
 * tenant slug is configured. The resolved tenant drives branding and
 * content for every public page — nothing is hardcoded per church.
 */
import { headers } from 'next/headers';
import { createApiClient, type PublicTenantInfo } from '@church-connect/api-client';
import { API_INTERNAL_URL } from './api';

export const DEFAULT_TENANT_SLUG = process.env.DEFAULT_TENANT_SLUG ?? 'hkm-ministries';

export interface ResolvedTenant {
  slug: string;
  info: PublicTenantInfo | null;
  available: boolean;
}

export async function resolvePublicTenant(): Promise<ResolvedTenant> {
  const hostHeader = (await headers()).get('host') ?? '';
  const host = hostHeader.split(':')[0];

  let slug = DEFAULT_TENANT_SLUG;
  // Custom domain mapping (production): resolve by verified tenant domain.
  if (!host.startsWith('localhost') && !host.includes('127.0.0.1') && host.includes('.')) {
    const directoryClient = createApiClient({
      baseUrl: API_INTERNAL_URL,
      fetchImpl: (input, init) => fetch(input, { ...init, cache: 'no-store' }),
    });
    try {
      const { items } = await directoryClient.public.tenants();
      // Domain-based lookup requires the tenant_domains API (platform);
      // subdomain heuristic for development previews: slug.space-z.ai.
      const sub = host.split('.')[0];
      const match = items.find((t) => t.slug === sub);
      if (match) slug = match.slug;
    } catch {
      // directory unavailable — fall back to the default tenant
    }
  }

  const client = createApiClient({
    baseUrl: API_INTERNAL_URL,
    fetchImpl: (input, init) => fetch(input, { ...init, cache: 'no-store' }),
  });
  try {
    const info = await client.public.tenant(slug);
    return { slug, info, available: true };
  } catch {
    // The site must still render (service starting / unknown tenant).
    return { slug, info: null, available: false };
  }
}

export interface PublicSettings {
  publicSiteEnabled?: boolean;
  externalWebsiteUrl?: string;
  hidePortalLink?: boolean;
  portalUrl?: string;
  tagline?: string;
  about?: string;
  vision?: string;
  mission?: string;
  leadershipIntro?: string;
  leaders?: { name: string; role: string; bio?: string }[];
  giving?: {
    paybillNumber?: string;
    accountName?: string;
    instructions?: string;
  };
  livestream?: {
    url?: string;
    scheduleNote?: string;
  };
  privacyNote?: string;
  contactEmail?: string;
  contactPhone?: string;
  address?: string;
  social?: { facebook?: string; instagram?: string; youtube?: string; x?: string };
}

export function settingsOf(tenant: ResolvedTenant): PublicSettings {
  return (tenant.info?.settings ?? {}) as PublicSettings;
}
