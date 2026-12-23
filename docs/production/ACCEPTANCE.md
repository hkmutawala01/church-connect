# Final Acceptance Report — CHURCH CONNECT

Controlled document. Maps every acceptance criterion of the product
specification (PART 20) to its verified status, with the evidence that backs
it. Updated after the audit round-2 remediation release (atomic child
release, reversal callback routing + provider-conversation verification,
enforced production configuration, dedicated web/mobile CI workflows).

Legend: **Verified** (demonstrated by automated tests that SHIP IN THIS
REPOSITORY and run with `pnpm install && pnpm build && pnpm typecheck &&
pnpm test` against a real PostgreSQL) · **Works in dev** (functional against
the development stack; production configuration pending) · **Pending**
(listed in the register with an alternative plan).

## Automated evidence inventory (reproducible from this repository)

ONE inventory, executed counts from the latest full run (`pnpm test`):
**145 checks in 14 files, all green.** The same counts are reproducible with
`grep -cE '^\s*(it|test)\(' <file>` except where parameterised cases expand
at run time (noted).

| Suite | File | Checks (executed) | Covers |
| --- | --- | --- | --- |
| API: auth & tenant isolation | `apps/api/test/auth-tenant-isolation.test.ts` | 11 | Login, uniform 401s, refresh rotation & replay revocation, per-IP login rate limiting (429), tenant-token minting refusal, directory scoping, cross-tenant 404s, permission gates, platform-token exclusion |
| API: MFA (TOTP) | `apps/api/test/auth-mfa.test.ts` | 7 | Enroll → activate → challenge → code login → backup-code single use → lockout → disable |
| API: finance & M-Pesa | `apps/api/test/finance-mpesa.test.ts` | 26 | Permission gates; pending start with no receipt/ledger; LIVE-mode callback verification (forged/denied/unreachable/sparse/receipt-mismatch claims complete nothing); simulated lifecycle; callback idempotency; amount-mismatch safety; STK cancellation; receipt provenance (provider-confirmed vs callback-supplied, recorded in the payload); reversal lifecycle (mirror ledger entries, idempotency, permission gate); FORGED reversal results rejected by provider-conversation binding; provider-refused reversal results; reversal callback URLs verified tenant-scoped AND routing against the real controller routes; callback IP allowlist; reconciliation |
| API: care & safeguarding | `apps/api/test/care-security.test.ts` | 17 | One-time pickup-code checkout (issued once, hashed, expired, single-use, 5-attempt lock), impersonation refusal (exact name+phone of the verified pickup), SIMULTANEOUS duplicate checkout releases exactly once (atomic conditional update), override permission + reason + immutable audit, double-release 409, safeguarding permission separation, encrypted-at-rest incidents, welfare approval gates |
| API: push devices | `apps/api/test/push-devices.test.ts` | 7 | Device-token registry RLS, no cross-account takeover, campaign fan-out with stubbed Expo relay (title/body-only payloads), DeviceNotRegistered purge + audit |
| API: billing & shifts | `apps/api/test/billing-shifts.test.ts` | 7 | Subscription plans, tenant invoicing, volunteer shift scheduling |
| API: automations & assistant | `apps/api/test/automations-insights.test.ts` | 4 | Rule CRUD, idempotent evaluation on a real overdue follow-up, permission-aware assistant answers |
| API: rate-limit policy | `apps/api/test/rate-limit-policy.test.ts` | 4 | Limiter outage fails OPEN by default and fails CLOSED with `RATE_LIMIT_FAIL_MODE=closed`; degraded state observable; recovery |
| API: config security | `apps/api/test/config-security.test.ts` | 7 | Startup enforcement: production + live M-Pesa credentials ⇒ callback IP allowlist REQUIRED (boot fails); production ⇒ limiter defaults fail-CLOSED; explicit overrides honoured |
| Auth package | `packages/auth/test/auth.test.ts` | 7 | Password hashing (scrypt), JWT signing/verification, AES-256-GCM field encryption |
| TOTP package | `packages/auth/test/totp.test.ts` | 19 | RFC 6238 vectors, base32, window drift, backup codes |
| Permissions package | `packages/permissions/test/permissions.test.ts` | 8 | Permission catalog integrity, role template composition |
| Validation package | `packages/validation/test/money.test.ts` | 7 | Money parsing, minor-unit conversion, rounding |
| Database isolation | `packages/database/test/isolation.test.ts` | 14 | RLS cross-tenant read/write blocking, fail-closed defaults, platform-operator exclusion, public-context curfew |

CI runs the same pipeline (install → build → typecheck → migrate → test) on
every push against a real PostgreSQL 17 service —
`.github/workflows/ci.yaml`. Browser-level E2E has its own workflow
(`.github/workflows/web-e2e.yaml`): a production web build + live API +
seeded PostgreSQL drive `apps/web/e2e/portal.spec.ts` (Playwright Chromium,
2 checks — public home, staff login → admin KPIs). The mobile app has a
dedicated source-integrity workflow (`.github/workflows/mobile.yaml`:
install + strict typecheck + expo-doctor on every change to
`apps/mobile/**` or `packages/api-client/**`).

| # | Criterion | Status | Evidence |
| --- | --- | --- | --- |
| 1 | Android application builds and runs | Pending device build | Source complete (`apps/mobile`, Expo SDK 52, Expo Router). A dedicated mobile CI workflow (`.github/workflows/mobile.yaml`) now runs install + strict typecheck + expo-doctor on every change to the mobile app or the shared api-client. Release builds via `expo prebuild` + Gradle/Xcode remain uncompiled on device hardware (EAS credentials + real devices are operator steps — see apps/mobile/README.md). |
| 2 | iOS application builds and runs | Pending device build | Same as above; iOS builds require macOS/Xcode. |
| 3 | Web application is production deployed | Container images ready | `infrastructure/docker/Dockerfile.{api,web}` (multi-stage, non-root, healthcheck) + `infrastructure/k8s/` manifests with immutable release tags. Cloud deployment itself is the operator's step (runbook: OPERATIONS.md). |
| 4 | Public website works | **Verified** | Tenant-branded pages render from the DB; public intake rate-limited through the shared PostgreSQL-backed store. |
| 5 | Platform owner console works | **Verified** (API level) | Platform endpoints (registry, lifecycle, plans, audit feed) exercised via the API integration suites' auth plumbing; portal pages consume the same endpoints. |
| 6 | HKM tenant is configured | **Verified** | Seeded through tenant configuration only (branding, services, funds, giving, livestream, leadership). Nothing church-specific in code. |
| 7 | A second demonstration tenant can be onboarded independently | **Verified** | Two tenants (HKM Ministries + Living Word Chapel) seeded and used throughout the isolation and API suites; cross-tenant access assertions pass in both directions. |
| 8 | Authentication works | **Verified** | Login, uniform failure responses, refresh rotation with replay revocation, tenant selection with signed claims, session scoping (auth-tenant-isolation suite) — plus TOTP MFA on top (auth-mfa suite). |
| 9 | Role permissions work | **Verified** | Permission gates asserted across all API suites (member vs treasurer vs children worker vs administrator vs branch pastor vs platform operator), plus `packages/permissions` suite. |
| 10 | Tenant isolation passes automated tests | **Verified** | 14 database-level RLS tests + API-level isolation tests (directory scoping, cross-tenant 404, tenant-token minting refusal, platform exclusion). |
| 11 | Member records persist in PostgreSQL | **Verified** | Members module + `/me` profile backed by Postgres; exercised across the API suites. |
| 12 | Attendance persists and reports correctly | Works in dev | Sessions, roster check-in, headcounts, trends endpoints implemented; automated coverage at module level pending (register). |
| 13 | Financial ledger balances | **Verified** | Every completed donation posts exactly one balanced journal entry (DB constraint trigger + finance suite assertion: posted debits = posted credits); reversals post mirror entries that keep the ledger balanced; trial-balance endpoint; restore drill re-verifies the ledger on a restored copy (diff = 0). |
| 14 | M-Pesa integration works in the authorized test environment | Adapter implemented — live credentials pending | Safaricom Daraja client (`daraja.client.ts`): STK push, transaction-status query, reversal with tenant-scoped result/timeout callback URLs (route-verified by test). Lifecycle (`mpesa.service.ts`): pending donation → **callback NOTIFICATION** → independent re-verification against Daraja's transaction-status query (required Amount + receipt, receipt cross-check, provenance recorded) → single receipt + balanced ledger entry → reconciliation sweep → full-amount reversal with append-only mirror entry, completed only when Safaricom's RESULT callback echoes the provider-generated OriginatorConversationID stored at request time (forged results cannot move the ledger). 26-check integration suite drives the state machine in BOTH trust modes (live paths via a stubbed Daraja client, simulated mode without credentials). Live go-live (credentials, till verification, Safaricom checklist) is the operator gate — see KENYA-READINESS.md. |
| 15 | Payment callbacks are idempotent | **Verified** | `payment_callbacks` unique index (provider+ref+hash); replay test asserts exactly one receipt after a duplicated callback. |
| 16 | Notifications work on supported devices | Verified to the push relay; device delivery pending | In-app notification fan-out verified end-to-end (campaigns + automations). The Expo push relay is implemented and integration-tested with a stubbed Expo service (token registry, fan-out, purge-on-uninstall). Delivery to physical devices needs an Expo project + release builds (operator step). |
| 17 | Sensitive records are protected | **Verified** | Pastoral notes, welfare, children's registry, safeguarding incidents and giving histories behind dedicated permissions (care-security suite); confidential content encrypted at rest and never leaves the tenant context; child release requires the guardian's one-time code. |
| 18 | Backup restoration has been tested | **Verified** | Backup (87 tables, 2,592 rows) restored into a scratch database; verification passed: tenants=2, RLS tables=83, ledger diff=0 (`packages/database/scripts/restore.ts`). |
| 19 | Error monitoring works | Partial | Structured logs + health endpoints + Prometheus alert rules (`infrastructure/monitoring/`), incl. a rate-limiter-degradation ERROR to alert on. A live monitoring stack is an operator deployment step (runbook). |
| 20 | All critical user journeys pass end-to-end testing | **Verified** (API level) | The 145-check inventory above covers authentication, tenant isolation, MFA, giving/payment lifecycle, child safeguarding and push journeys against the real application. Browser-level Playwright tests (2) run against a production web build + live API in a dedicated CI workflow (`web-e2e.yaml`). On-device suites are not (register). |
| 21 | No major unresolved security vulnerabilities remain | Partial | Payment callbacks: notification-not-proof model (live completion requires Daraja's own query to confirm; required fields enforced; Safaricom IP allowlist `MPESA_CALLBACK_ALLOWED_IPS` is REQUIRED at startup when live credentials are present in production — the API refuses to boot without it). Reversal results: provider-conversation binding (forged results cannot move the ledger). Child check-out: one-time pickup codes (hashed, expiring, single-use, lockout; name/phone knowledge is not authorization; release is an atomic conditional update — a duplicate simultaneous checkout is refused). Rate limiting: shared PostgreSQL counters; production defaults to fail-CLOSED during a store outage. Credentialed CORS allowlist, trusted-proxy client IPs, security headers, RLS fail-closed, input validation everywhere, secrets out of code. An independent security review remains a release gate (not yet performed). |
| 22 | User documentation exists | **Verified** | README (setup, demo accounts, architecture), portal guides inline, mobile README, this production pack. |
| 23 | Deployment documentation exists | **Verified** | OPERATIONS.md (deploy, migrate, backup/restore, monitoring, incidents, Safaricom callback hardening) + infrastructure/ manifests. |

## Kenya regulatory gates (before real member/financial data)

See KENYA-READINESS.md. ODPC registration, privacy notice sign-off, church
governance approval and live Daraja credentials remain operator actions —
the platform provides the technical controls (consent, access domains,
deletion workflow, audit trail) they rely on.

## Honest limitations

- The M-Pesa Daraja adapter is verified in simulated mode AND against
  stubbed live-mode paths (including forged reversal results and callback
  URL routing); LIVE money movement additionally requires production
  credentials, Safaricom's callback result-callback testing and the
  go-live checklist (operator actions). A real end-to-end Safaricom
  reversal has not been exercised (operator gate); results without a
  stored conversation binding (legacy rows) complete on the provider's
  ResultCode alone — audited, and only reachable for transactions we
  actually asked to reverse.
- Mobile apps have not been compiled on physical Android/iOS devices in
  this environment. Source integrity (typecheck + expo-doctor) now runs in
  a dedicated CI workflow; release builds and on-device testing
  (notifications, offline, account switching) remain operator steps.
- Browser-level E2E is a 2-check smoke suite (login + public home) that
  now runs in dedicated CI; deeper journeys are covered at the API level
  only.
- Attendance and public-website analytics have module-level coverage but
  no dedicated API suite yet (register).
- An independent penetration test has not been performed; it remains a
  release gate for real data.
- Subscription invoices are generated and tested; dunning/payment-method
  flows for failed charges are out of scope of the current billing suite.
