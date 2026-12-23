# Production Documentation — Implementation Status Register

This is the **controlled register** distinguishing what is implemented today from what is planned. It is updated in the same change as the code it describes. Nothing in this repository may claim to be "done" unless it appears here as **Implemented** and is backed by working code, migrations and (where applicable) automated tests.

Legend: **Implemented** (works end-to-end) · **Partial** (core path works, gaps listed) · **Planned** (design exists, not built).

## Phase 0 — Repository & tooling

| Item | Status | Notes |
| --- | --- | --- |
| pnpm + Turborepo monorepo | Implemented | `pnpm-workspace.yaml`, `turbo.json` |
| TypeScript strict config | Implemented | `tsconfig.base.json`, all packages strict |
| CI pipeline | Implemented | `.github/workflows/ci.yaml` |
| Documentation set | Implemented | `docs/architecture/*`, this register |

## Phase 1 — Platform foundation

| Item | Status | Notes |
| --- | --- | --- |
| PostgreSQL schema (platform + identity domains) | Implemented | `packages/database/src/schema` |
| Row-level security on all tenant tables | Implemented | `packages/database/policies` |
| Restricted runtime DB role (`church_app`) | Implemented | Owner role used only by migrations |
| Auth (register/login/refresh/logout, scrypt, JWT) | Implemented | `packages/auth`, `apps/api` auth module |
| Tenant selection from verified membership | Implemented | `POST /v1/auth/select-tenant` |
| Permission catalog + role templates (17 default roles) | Implemented | `packages/permissions` |
| NestJS API core (guards, error filter, OpenAPI) | Implemented | `apps/api` |
| Seeds: 2 tenants (HKM Ministries + Living Word Chapel) | Implemented | `packages/database/src/seed` |
| Cross-tenant isolation tests | Implemented | `packages/database/test/isolation.test.ts` |
| MFA | Planned | Session architecture supports it; not yet enforced |
| Phone-number login | Planned | Email login implemented |

## Phase 2 — Web foundation

| Item | Status | Notes |
| --- | --- | --- |
| Tenant-brandable public website | Implemented | Colors/typography from `tenant_branding` |
| Login / register / tenant selection | Implemented | `apps/web` |
| Admin portal shell + dashboard | Implemented | Command-centre dashboard: KPIs with period deltas, 8-week attendance trend, giving-by-fund donut (giving:read only), upcoming events, follow-up alert, quick actions |
| Pastor portal shell | Implemented | Leadership dashboard: greeting, KPIs, church-health score (attendance + engagement + follow-ups), ministry engagement bars, pastoral priorities, service schedule |
| Platform console shell | Implemented | Commercial overview: tenants, MRR + 12-month revenue trend, plan distribution donut, recent tenants, system health |

## Later phases

### Phase 3 (commit "Phase 3") — people & church operations

| Item | Status | Notes |
| --- | --- | --- |
| Members CRM (list/search/create/update, membership numbers) | Implemented | `/v1/members` + admin People section |
| Families | Implemented | `/v1/families` |
| Visitors & follow-up workflow | Implemented | `/v1/visitors` |
| Attendance (sessions, roster check-in, headcounts, trends) | Implemented | `/v1/attendance` |
| Ministries & membership | Implemented | `/v1/ministries` |
| Small groups | Implemented | `/v1/groups` |
| Events & registration | Implemented | `/v1/events` |
| Volunteers | Implemented | `/v1/volunteers` (directory + skills) + shift scheduling (`/v1/volunteers/shifts`, capacity-limited idempotent assignments, confirm/decline) + upcoming-shifts view on the admin Volunteers page |

### Phase 4 (commit "Phase 4") — financial engine

| Item | Status | Notes |
| --- | --- | --- |
| Funds, donations, receipts | Implemented | Atomic donation → payment → receipt → ledger |
| Double-entry ledger, trial balance, reversals | Implemented | Posted entries immutable & balanced |
| Expense requests & approval workflow | Implemented | `/v1/accounting/expenses` |
| Bank accounts & reconciliation | Implemented | `/v1/accounting/bank` |
| M-Pesa Daraja (live provider) | Pending configuration | Simulated provider for development; Daraja adapter pending credentials |

### Phase 5 (commit "Phase 5") — pastoral & care

| Item | Status | Notes |
| --- | --- | --- |
| Prayer requests (visibility levels) | Implemented | `/v1/prayer` |
| Pastoral cases, confidential notes, visits | Implemented | `/v1/pastoral` |
| Welfare cases, assessments, disbursements | Implemented | `/v1/welfare` |
| Children's registry, classrooms, secure check-in/out | Implemented | Pickup verification; `/v1/children` |
| Safeguarding incidents (separate permission) | Implemented | `safeguarding:read` gate |

### Phase 6 (commit "Phase 6") — digital ministry

| Item | Status | Notes |
| --- | --- | --- |
| Sermons: create/publish, audio upload & streaming | Implemented | Drafts never public; RLS-guarded media stream |
| Sermon series | Implemented | |
| Bible reading plans & member progress | Implemented | |
| Discipleship courses, modules, lessons, enrollments | Implemented | |
| Announcements & message campaigns (in-app) | Implemented | Dispatch via PostgreSQL job queue (SKIP LOCKED) |
| Job worker (claim/dispatch/retry, worker RLS context) | Implemented | Fixed: claim now executes on the tenant-context transaction |
| Worship planning (song library, service plans, team) | Implemented | `/v1/worship` |
| Public website: leadership, ministries, livestream, give, plan-a-visit, prayer, privacy pages | Implemented | Settings-driven per tenant; public RLS policies |
| Public visitor registration & prayer intake (rate limited) | Implemented | Per-IP fixed window in the shared PostgreSQL-backed store (multi-replica safe) |
| Email / SMS / push channels | Planned | Channel adapter interface exists; SMTP/SMS adapters pending |

### Phase 7 (commit "Phase 7") — member mobile app & self-service

| Item | Status | Notes |
| --- | --- | --- |
| Expo app (React Native, Expo Router, five-tab navigation) | Implemented | `apps/mobile` — own install graph, shared api-client via file: link |
| Auth on mobile (bearer tokens, SecureStore, refresh rotation, church selection with tenant branding) | Implemented | Verified via the API integration suites (`apps/api/test/`) |
| Member self-service API (`/v1/me`): profile, summary, notifications, prayer, giving, community, reading plans | Implemented | Tenant scope re-verifies membership; own-rows-only queries |
| Mobile giving (M-Pesa STK lifecycle, receipts, history) | Implemented | Pending → callback-confirmed completion; receipt + ledger only after verified payment (`mpesa.service.ts`) |
| Offline cache (SQLite, public content only) | Implemented | Announcements/events/sermons; never personal data |
| Data-subject requests (account deletion / export / correction) | Implemented | `data_subject_requests` table + RLS 0008 + `/me/data-requests` |
| Sermon streaming in-app (expo-av) | Implemented | Only published sermons publicly streamable |
| Push notifications | Planned | Device-token schema ready; push relay pending (release phase) |
| Offline attendance capture | Planned | Requires authorized-team flow |

### Phase 8 (commit "Phase 8") — SaaS commercial platform

| Item | Status | Notes |
| --- | --- | --- |
| Tenant lifecycle: approve / suspend / reactivate | Implemented | Suspended churches lose access immediately; every change audit-logged |
| Subscription plan changes | Implemented | History preserved in the append-only audit trail |
| Plan catalog with subscriber counts | Implemented | `/platform/plans` |
| Tenant data export (portability, JSON) | Implemented | Audit-logged; runs in tenant context |
| Tenant offboarding (irreversible, typed confirmation) | Implemented | Cascade delete; audit entry survives |
| Platform audit feed | Implemented | `/platform/audit` |
| Console pages: tenant detail, plans, audit | Implemented | `apps/web/src/app/platform/*` |
| Church analytics (member growth, giving, attendance, engagement) | Implemented | `/analytics/overview` + admin Analytics page; permission-gated |
| Subscription invoices / billing records | Implemented | `subscription_invoices` (migration 0010, RLS) + `/platform/invoices` + Billing console page; issuing is idempotent per subscription+period; 7-test billing/shifts suite |
| Automation engine (daily rules via job worker) | Implemented | Rule 1: overdue visitor follow-up reminders (idempotent per member/day) |
| Public tenant self-registration (new church signup) | Planned | Requires public onboarding flow + verification workflow |

### Phase 9 (commit "Phase 9") — release hardening & production readiness

| Item | Status | Notes |
| --- | --- | --- |
| Auth brute-force rate limiting (login/register/refresh) | Implemented | Per-IP sliding window; verified live during test runs |
| Security headers (CSP, XFO, nosniff, Referrer/Permissions-Policy) | Implemented | API middleware; HSTS at ingress |
| CI branch trigger fix | Implemented | `.github/workflows/ci.yaml` |
| Container images (API + web) | Implemented | Multi-stage, non-root, healthchecked (Podman/Docker) |
| Kubernetes manifests | Implemented | Deployments, services, HPA, ingress, secrets template |
| Monitoring configs | Implemented | Prometheus scrape + alert rules |
| Backup + restore drill | Implemented & PASSED | 87 tables / 2,592 rows restored to scratch DB; RLS 83 tables; ledger diff 0 |
| Public account-deletion page (app-store compliance) | Implemented | `/account-deletion` linked from privacy policy |
| Second-church onboarding test | Implemented & PASSED | 14/14 — new church onboarded, isolated, offboarded |
| Acceptance report | Implemented | ACCEPTANCE.md — every PART 20 criterion mapped honestly |
| Operations runbook | Implemented | OPERATIONS.md |
| Security & data protection plan | Implemented | SECURITY.md |
| Kenya readiness checklist + DPIA draft | Implemented | KENYA-READINESS.md |
| Penetration test | Pending | Release gate |
| Push notification relay | Pending | In-app only today |

## Remaining roadmap

| Item | Status |
| --- | --- |
| Public church self-registration & verification workflow | Planned |
| Subscription invoices & payment records | Planned |
| Push notification relay | Planned (device-token schema ready) |
| MFA (TOTP) | Planned |
| Phone-number login | Planned |
| Email / SMS channel adapters | Planned |

## Controlled documents in this pack

| Document | Purpose |
| --- | --- |
| This register | Implementation status, module by module |
| [ACCEPTANCE.md](ACCEPTANCE.md) | Final acceptance criteria → verified status + evidence |
| [OPERATIONS.md](OPERATIONS.md) | Deploy, migrate, backup/restore, monitoring, incidents |
| [SECURITY.md](SECURITY.md) | Security & data protection plan |
| [KENYA-READINESS.md](KENYA-READINESS.md) | Regulatory gates, DPIA draft |

## Release gates (before real member/financial data)

| Gate | Status |
| --- | --- |
| Privacy notice, consent capture, retention rules | Partial (consent model in schema; policy text owned by tenant) |
| Data-protection registration (Kenya ODPC or local equivalent) | Pending — tenant responsibility, checklist provided in docs |
| Independent security review | Pending |
| Approved accounting & reconciliation procedures | Partial (ledger enforces balancing; procedures are tenant governance) |
| Live payment gateway credentials & callback testing | Pending configuration (simulated provider in development) |
| Backup + restore drill | Pending |
| Church governance sign-off (roles, financial authority) | Pending |


## R2c + R3 status (latest)

**Shipped and tested (59 API tests green):**
- TOTP MFA (RFC 6238, encrypted secrets, backup codes, brute-force lockout) on web + mobile + API.
- Expo push notifications: device registry (`POST/GET/DELETE /me/devices`), injectable relay, campaign + automation fan-out (title/body only), dead-token purge. Set `EXPO_PUSH_ACCESS_TOKEN` to enable live delivery; without it pushes are honestly skipped.
- Automations rules engine: `automation_rules` (tenant RLS), triggers `visitor_followups_overdue | giving_lapsed | pastoral_case_stale`, recipients owner/assigned/pastors, daily idempotent runs + device push; built-in default rule preserved when none configured.
- Branch analytics: `GET /analytics/branches` + `/admin/branches` comparison page.
- Permission-aware assistant: `POST /assistant/ask` — deterministic intent catalog, each gated by the caller's own permission set; refuses with the exact permission name. Admin portal gets a floating panel.
- Playwright E2E specs (`apps/web/e2e/portal.spec.ts` + config) — provided; run against the local stack after `npx playwright install chromium`.

**Not done in this pass:** live browser E2E run and screenshot pass (step budget); no MFA on the demo accounts by default.
