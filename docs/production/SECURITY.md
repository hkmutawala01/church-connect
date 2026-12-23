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
  posted entries are immutable with append-only mirror reversals.
- Payments: provider abstraction only — no payment credentials ever reach
  the browser or the app; callbacks are NOTIFICATIONS, not proof — in live
  mode every success claim is re-verified against the provider's own
  transaction-status query before a receipt or ledger entry exists,
  required confirmation fields are enforced, receipts record their
  provenance (provider-confirmed vs callback-supplied), callbacks are
  idempotent, and source-IP restriction to Safaricom's ranges
  (`MPESA_CALLBACK_ALLOWED_IPS`) is REQUIRED at boot when live credentials
  are present in production.
- M-Pesa reversals: full-amount only, one active reversal per payment
  (409 on duplicates); the ledger only moves when Safaricom's RESULT
  callback echoes the provider-generated OriginatorConversationID stored
  at request time — a forged result cannot post the mirror entry.
- Children's check-out: the guardian's one-time pickup code (hashed,
  expiring, single-use, lockout after 5 wrong attempts) is the only
  authorization — knowing a name or phone number is never enough. The
  release is an atomic conditional UPDATE, so two simultaneous checkouts
  with the same valid code release exactly once (regression-tested).
- Rate limiting: shared PostgreSQL counters across replicas; production
  defaults to fail-CLOSED during a store outage (`RATE_LIMIT_FAIL_MODE`
  overrides).
- MFA (TOTP with backup codes and lockout) and Expo push relay implemented
  with integration coverage.
- Secrets: no secrets in code; production fails to boot with development
  defaults or a live-payment configuration missing the required Safaricom
  callback restrictions (`loadAppConfig` enforces this).

- Audit round 3 hardening: staff lifecycle flows with hashed single-use
  invitation tokens; per-request session checks (logout/suspension/password
  change kill access instantly); XFF trusted only from TRUSTED_PROXIES;
  account lockout, email verification and anti-enumeration password reset;
  TOTP replay prevention; scrypt N=2^17; database-enforced ledger
  immutability; sermon uploads restricted to sniffed audio and streamed
  with nosniff + CSP sandbox; request-body validation on all routes;
  encrypted backups; Swagger off in production.

## Known gaps (tracked in the register)

- Independent penetration test: release gate, not yet performed.
- Live Safaricom reversal + result-callback exercised only against a
  stubbed provider (operator sandbox test before go-live).
- Physical-device (Android/iOS) builds outstanding; mobile source
  integrity (typecheck + expo-doctor) runs in dedicated CI.
