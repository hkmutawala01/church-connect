/**
 * Typed API client shared by the web app and the mobile app.
 *
 * Transport is plain `fetch` (browser, React Native and Node all provide it),
 * so the client carries no runtime dependencies. Authentication uses either
 * cookies (web, same-origin) or bearer tokens (mobile, secure storage).
 */
import type {
  AuthSession,
  AuthTokens,
  MembershipInfo,
  PaginatedResult,
  TenantSummary,
} from '@church-connect/types';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export interface ApiClientOptions {
  /** Base URL WITHOUT trailing slash, e.g. "/api/v1" or "https://api.example.com/v1". */
  baseUrl: string;
  /** Returns the current access token (bearer mode). */
  getAccessToken?: () => string | null | undefined;
  /** Called when the server issues new tokens (bearer mode). */
  onTokens?: (tokens: AuthTokens) => void;
  /** fetch implementation (defaults to global fetch). */
  fetchImpl?: typeof fetch;
  /** Extra headers applied to every request. */
  headers?: Record<string, string>;
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  query?: Record<string, string | number | boolean | undefined | null>;
  body?: unknown;
  /** Set when the endpoint returns tokens that should be captured. */
  expectsTokens?: boolean;
}

export interface PublicTenantInfo {
  tenant: TenantSummary & { timezone: string; currency: string; country: string | null };
  branding: {
    logoUrl: string | null;
    primaryColor: string;
    secondaryColor: string;
    accentColor: string;
  } | null;
  settings: Record<string, unknown>;
  branches: { id: string; name: string; location: string | null; isMain: boolean }[];
  services: {
    id: string;
    name: string;
    serviceType: string;
    dayOfWeek: number;
    startTime: string;
    endTime: string | null;
    location: string | null;
    branchId: string | null;
    isActive: boolean;
  }[];
}

export function createApiClient(options: ApiClientOptions) {
  const { baseUrl, getAccessToken, onTokens, fetchImpl = fetch, headers } = options;

  async function request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
    const absolute = /^https?:\/\//.test(baseUrl);
    const url = absolute
      ? new URL(`${baseUrl}${path}`)
      : new URL(`${baseUrl}${path}`, 'http://local.invalid');
    if (opts.query) {
      for (const [key, value] of Object.entries(opts.query)) {
        if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
      }
    }
    // Absolute base (server-side / native) keeps the full URL; relative base
    // (browser, same-origin) uses path + query only.
    const finalUrl = absolute ? url.toString() : url.pathname + url.search;

    const init: RequestInit = {
      method: opts.method ?? 'GET',
      headers: {
        'Content-Type': 'application/json',
        ...headers,
        ...(opts.body !== undefined ? {} : {}),
      },
      credentials: 'include',
    };
    const token = getAccessToken?.();
    if (token) init.headers = { ...init.headers, Authorization: `Bearer ${token}` };
    if (opts.body !== undefined) init.body = JSON.stringify(opts.body);

    const response = await fetchImpl(finalUrl, init);
    const text = await response.text();
    const payload = text ? JSON.parse(text) : {};

    if (!response.ok) {
      const err = (payload as { error?: { code?: string; message?: string; details?: unknown } })
        .error;
      throw new ApiError(
        response.status,
        err?.code ?? 'UNKNOWN',
        err?.message ?? `Request failed (${response.status})`,
        err?.details,
      );
    }
    if (opts.expectsTokens && payload.tokens) {
      onTokens?.(payload.tokens as AuthTokens);
    }
    return payload as T;
  }

  return {
    request,

    auth: {
      register: (input: { email: string; password: string; firstName: string; lastName: string; phone?: string }) =>
        request<{ user: AuthSession['user']; tokens: AuthTokens }>('/auth/register', {
          method: 'POST',
          body: input,
          expectsTokens: true,
        }),
      login: (input: { email: string; password: string }) =>
        request<{ user: AuthSession['user']; memberships: MembershipInfo[]; tokens: AuthTokens }>('/auth/login', {
          method: 'POST',
          body: input,
          expectsTokens: true,
        }),
      selectTenant: (input: { tenantId: string }) =>
        request<{ session: AuthSession; tokens: AuthTokens }>('/auth/select-tenant', {
          method: 'POST',
          body: input,
          expectsTokens: true,
        }),
      refresh: (refreshToken?: string) =>
        request<{ user: AuthSession['user']; membership: MembershipInfo | null; memberships: MembershipInfo[]; tokens: AuthTokens }>('/auth/refresh', {
          method: 'POST',
          body: { refreshToken },
          expectsTokens: true,
        }),
      logout: () => request<{ ok: true }>('/auth/logout', { method: 'POST' }),
      me: () => request<AuthSession>('/auth/me'),
    },

    public: {
      tenants: () => request<{ items: TenantSummary[] }>('/public/tenants'),
      tenant: (slug: string) => request<PublicTenantInfo>(`/public/tenant/${slug}`),
    },

    dashboard: {
      summary: () =>
        request<{
          members: {
            total: number;
            byStatus: Record<string, number>;
            newLast30Days: number;
            recent: { id: string; name: string; status: string; joinedAt: string | null; branchName: string | null }[];
          };
          branches: { total: number };
          services: {
            total: number;
            upcoming: { id: string; name: string; dayOfWeek: number; startTime: string; branchName: string | null }[];
          };
        }>('/dashboard/summary'),
    },

    platform: {
      overview: () =>
        request<{
          tenants: { total: number; active: number; pending: number; suspended: number };
          members: { total: number };
          plans: { id: string; code: string; name: string }[];
        }>('/platform/overview'),
      tenants: (query?: { q?: string; page?: number; pageSize?: number }) =>
        request<
          PaginatedResult<
            TenantSummary & {
              timezone: string;
              currency: string;
              country: string | null;
              subscription: { plan: string; status: string } | null;
              memberCount: number;
              branchCount: number;
            }
          >
        >('/platform/tenants', { query }),
    },
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
