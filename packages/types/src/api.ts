/** Shared API envelope contracts. Every endpoint returns one of these shapes. */

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export interface PaginatedResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface AuthTokens {
  /** Short-lived JWT. Sent as httpOnly cookie on web, bearer token on mobile. */
  accessToken: string;
  /** Opaque refresh token (30 days). Kept in an httpOnly cookie on web. */
  refreshToken: string;
  accessExpiresAt: string;
}

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  isPlatformUser: boolean;
}

export interface TenantSummary {
  id: string;
  name: string;
  slug: string;
  status: string;
}

export interface MembershipInfo {
  tenant: TenantSummary;
  status: string;
  isOwner: boolean;
  role: { id: string; key: string; name: string } | null;
}

export interface AuthSession {
  user: SessionUser;
  membership: MembershipInfo | null;
  memberships: MembershipInfo[];
  permissions: string[];
}
