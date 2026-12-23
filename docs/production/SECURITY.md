# Security & Data Protection Plan — Church Connect

How the platform protects church, member and financial data.

## Identity & access

- **Authentication**: email + password (scrypt, OWASP parameters, per-user
  salt), short-lived access tokens (JWT, signed tenant claim) and rotating
  refresh tokens bound to server-side sessions (revocable). Web uses
  httpOnly cookies; the mobile app uses bearer tokens stored in the OS
  keychain/keystore (Expo SecureStore).
- **Tenant context is never client-supplied**: the active tenant comes from
  a signed claim issued only after the server verified a membership, and is
  re-verified against the database on every request.
- **Authorization**: RBAC (17 default roles + custom roles) with a
  permission catalog; platform staff and church staff have disjoint
  permission sets. Sensitive domains (finance, children/safeguarding,
  pastoral notes, welfare) have dedicated permissions — access is explicit,
  never inherited from seniority.
- **Brute-force protection**: per-IP sliding-window rate limits on login,
  registration, refresh and all public intake endpoints.

## Tenant isolation (the core guarantee)

- Every tenant-owned table carries `tenant_id` with composite foreign keys
  that prevent cross-tenant references at the database level.
- **Row-level security is enabled and FORCED** on all 80+ tenant tables.
  The application connects as the restricted `church_app` role; only the
  migration role (used exclusively by `migrate.ts`) can bypass RLS.
- Isolation is proven by automated tests that run against real PostgreSQL
  under the production access model: cross-tenant reads return zero rows,
  cross-tenant INSERTs raise RLS violations, and no-context access fails
  closed (`packages/database/test/isolation.test.ts`).
- The platform operator sees per-tenant AGGREGATES through a purpose-built
  view — never member rows. Exports/offboarding run in the tenant's own
  context and are audit-logged.

## Data protection

- **Classification**: platform data (plans, subscriptions), tenant data
  (members, events, finances) and highly restricted data (pastoral cases,
  counselling notes, welfare records, children's records) — each with
  separate access domains.
- **Consent**: consent records (including child media consent) are captured
  per member with timestamps and withdrawal.
- **Data-subject rights**: account deletion, data export and correction
  requests are first-class records (`data_subject_requests`) with a tracked
  workflow surfaced in the app and on the public website.
- **Retention & audit**: append-only audit log records every privileged
  action (who, what, when, from where); it survives tenant offboarding.

## Application security

- Input validation on every endpoint (Zod schemas — malformed input never
  reaches the database).
- Security headers (CSP, X-Frame-Options DENY, nosniff, Referrer-Policy,
  Permissions-Policy) on all API responses; HSTS + TLS at the ingress.
- Fixed-precision money (never floats); every posted journal entry balances;
  posted entries are immutable with documented reversals.
- Payments: provider abstraction only — no payment credentials ever reach
  the browser or the app; callbacks verified server-side and idempotent.
- Secrets: no secrets in code; production fails to boot with development
  defaults (`loadAppConfig` enforces this).

## Known gaps (tracked in the register)

- MFA (TOTP) and phone-number login: planned.
- Push notifications: relay pending; in-app only today.
- Independent penetration test: release gate, not yet performed.
