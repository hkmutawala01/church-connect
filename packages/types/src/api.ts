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

// ── Login results (MFA-aware) ──────────────────────────────────────────────

/**
 * Returned by POST /auth/login when the password is correct but TOTP MFA is
 * enabled: no session exists yet, and the mfaToken is only a 5-minute
 * challenge that grants the right to submit one code.
 */
export interface MfaChallenge {
  mfaRequired: true;
  mfaToken: string;
}

export interface LoginSuccess {
  user: SessionUser;
  memberships: MembershipInfo[];
  tokens: AuthTokens;
}

export type LoginResult = MfaChallenge | LoginSuccess;

/** Result of POST /auth/login followed by a valid MFA code. */
export interface MfaLoginResult {
  user: SessionUser;
  memberships: MembershipInfo[];
  tokens: AuthTokens;
}

export interface MfaStatus {
  enabled: boolean;
  /** A secret was generated but not yet confirmed with a first code. */
  pending: boolean;
  backupCodesRemaining: number;
}

export interface MfaEnrollment {
  secret: string;
  provisioningUri: string;
}

