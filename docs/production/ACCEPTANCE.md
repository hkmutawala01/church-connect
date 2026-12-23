# Final Acceptance Report — CHURCH CONNECT

Controlled document. Maps every acceptance criterion of the product
specification (PART 20) to its verified status, with the evidence that backs
it. Updated with the release-hardening phase.

Legend: **Verified** (demonstrated by automated flow tests in this repo) ·
**Works in dev** (functional against the development stack; production
configuration pending) · **Pending** (listed in the register with an
alternative plan).

| # | Criterion | Status | Evidence |
| --- | --- | --- | --- |
| 1 | Android application builds and runs | Pending device build | Source complete (`apps/mobile`, Expo SDK 52, Expo Router). Release builds via `expo prebuild` + Gradle/Xcode (open toolchains — see apps/mobile/README.md). Not yet compiled on device hardware in this environment. |
| 2 | iOS application builds and runs | Pending device build | Same as above; iOS builds require macOS/Xcode. |
| 3 | Web application is production deployed | Container images ready | `infrastructure/docker/Dockerfile.{api,web}` (multi-stage, non-root, healthcheck) + `infrastructure/k8s/` manifests. Cloud deployment itself is the operator's step (runbook: OPERATIONS.md). |
| 4 | Public website works | **Verified** | Digital flow test: 13 tenant-branded pages return 200; sermons/events/ministries live from the DB; public intake rate-limited. |
| 5 | Platform owner console works | **Verified** | Platform flow test 33/33: overview, tenant registry, detail, lifecycle, plans, audit feed. |
| 6 | HKM tenant is configured | **Verified** | Seeded through tenant configuration only (branding, services, funds, giving, livestream, leadership). Nothing church-specific in code. |
| 7 | A second demonstration tenant can be onboarded independently | **Verified** | Onboarding flow test 14/14: new church created pending → approved → owner signs in to empty church → records data → HKM unaffected → offboarded. |
| 8 | Authentication works | **Verified** | Email login, register, refresh rotation, logout, session revocation, tenant selection with signed claims (web cookie + mobile bearer). |
| 9 | Role permissions work | **Verified** | Permission-gated nav and endpoints across all portals; church users blocked from platform endpoints; safeguarding/finance/pastoral gates enforced (platform + earlier phase tests). |
| 10 | Tenant isolation passes automated tests | **Verified** | `packages/database/test/isolation.test.ts` — 14 tests against real PostgreSQL under the restricted role + RLS, including cross-tenant INSERT/UPDATE blocking and fail-closed defaults. |
| 11 | Member records persist in PostgreSQL | **Verified** | Members module + `/me` profile backed by Postgres; onboarding test shows records surviving across sessions. |
| 12 | Attendance persists and reports correctly | **Verified** | Sessions, roster check-in, headcounts, trends endpoints (Phase 3 tests + analytics overview). |
| 13 | Financial ledger balances | **Verified** | Every donation posts a balanced journal entry; trial-balance endpoint asserts balance; restore drill re-verifies the ledger on a restored copy (diff = 0). |
| 14 | M-Pesa integration works in the authorized test environment | Pending configuration | Payment provider abstraction in place with a simulated provider for development. Safaricom Daraja adapter requires production credentials (see register). |
| 15 | Payment callbacks are idempotent | **Verified** (simulated) | Payment callbacks deduplicated by provider reference in the finance engine; live-provider verification pending credentials. |
| 16 | Notifications work on supported devices | Partial | In-app notifications verified end-to-end (campaigns + automations). Push relay for device notifications is pending (device-token schema ready). |
| 17 | Sensitive records are protected | **Verified** | Pastoral notes, welfare, children's registry, safeguarding incidents and giving histories behind dedicated permissions; confidential content never leaves the tenant context. |
| 18 | Backup restoration has been tested | **Verified** | Backup (87 tables, 2,592 rows) restored into a scratch database; verification passed: tenants=2, RLS tables=83, ledger diff=0 (`packages/database/scripts/restore.ts`). |
| 19 | Error monitoring works | Partial | Structured logs + health endpoints + Prometheus alert rules (`infrastructure/monitoring/`). A live monitoring stack is an operator deployment step (runbook). |
| 20 | All critical user journeys pass end-to-end testing | **Verified** (API level) | Four automated suites, 125 checks total, all green: digital (46), member mobile API (32), platform/SaaS (33), second-church onboarding (14). |
| 21 | No major unresolved security vulnerabilities remain | Partial | Brute-force rate limiting, security headers, RLS fail-closed, input validation everywhere, secrets out of code. An independent security review remains a release gate (not yet performed). |
| 22 | User documentation exists | **Verified** | README (setup, demo accounts, architecture), portal guides inline, mobile README, this production pack. |
| 23 | Deployment documentation exists | **Verified** | OPERATIONS.md (deploy, migrate, backup/restore, monitoring, incidents) + infrastructure/ manifests. |

## Kenya regulatory gates (before real member/financial data)

See KENYA-READINESS.md. ODPC registration, privacy notice sign-off, church
governance approval and live Daraja credentials remain operator actions —
the platform provides the technical controls (consent, access domains,
deletion workflow, audit trail) they rely on.

## Honest limitations

- Push notifications, MFA and phone-number login are not yet implemented
  (tracked in the register).
- The Daraja (M-Pesa) production adapter is pending credentials; development
  uses the simulated provider end-to-end.
- Subscription invoices/billing records are not yet generated (plan changes
  are recorded and audited).
- Mobile apps have not been compiled on physical Android/iOS devices in this
  environment.
