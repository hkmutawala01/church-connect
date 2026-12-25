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
| MFA (TOTP + backup codes + lockout) | Implemented | `auth-mfa.test.ts` (7 checks); required for privileged roles in production |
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
| Push notifications | Implemented | Expo relay with injectable stub; live delivery needs `EXPO_PUSH_ACCESS_TOKEN` |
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
| Push notification relay | Implemented (stub) | Live delivery pending `EXPO_PUSH_ACCESS_TOKEN`; without it pushes are honestly skipped |

## Remaining roadmap

| Item | Status |
| --- | --- |
| Public church self-registration & verification workflow | Planned |
| Phone-number login | Planned |
| Email / SMS channel adapters | SMTP adapter implemented (N4) — `SMTP_URL`/`MAIL_FROM`/`APP_URL`; production refuses mail flows without it; SMS still planned |
| Live push delivery | Pending `EXPO_PUSH_ACCESS_TOKEN` (relay implemented + integration-tested) |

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
| Backup + restore drill | Implemented & PASSED | Restores verified (RLS intact, ledger balanced); OFF-SITE copy is the operator step still open |
| Church governance sign-off (roles, financial authority) | Pending |


## Re-audit of the two former audits (latest)

A line-by-line comparison of BOTH former audit files — the original code
and security audit (44 findings) and the second-audit report (N1-N13) —
against the code as it stood, verified IN CODE (not from this register).
**Honest verdict: the register was ahead of the truth.** Most findings were
genuinely closed across the rounds, but twelve items the earlier rounds had
left "open by design" were still open, and are now closed here:

- **C3 — export & offboarding.** The "full export" still returned COUNTS
  (`members: memberRows.length`), and offboarding still hard-deleted the
  tenant. Now: the export is a dual-control flow — platform staff request
  it, the CHURCH OWNER receives a one-time code by email, and only the code
  unlocks a COMPLETE export of every tenant table (introspected, so new
  tables are included automatically). Offboarding is a SOFT delete
  (`status='offboarded'`, access cut immediately) with a 30-day retention
  window; the hard purge runs as a separate daily step (ledger-cascade
  safe). Tests: authorisation flow incl. wrong/reused codes, complete
  tables, soft-delete window.
- **C6 — one shared paybill.** Tenants now store their OWN Daraja
  credentials (`tenant_mpesa_settings`, migration 0012) AES-256-GCM
  encrypted at rest; every money operation resolves the tenant's client
  first, with the deployment-level credentials as fallback and production
  still refusing unconfigured M-Pesa entirely. Secrets never come back from
  the API (masked read-back). Tests: encrypted-at-rest, masked, denied to
  members without `settings:write`.
- **H5 — branch scope.** The seeded branch pastor's role carried a branch
  binding the guard ignored. The scope guard now exposes the actor's branch
  and members/visitors listings enforce it (own branch + unassigned).
  Test: the branch pastor's member list is strictly smaller than the
  owner's and never crosses branches.
- **H9 — data-subject requests.** Staff can now list and process
  (`completed`/`rejected`/`in_progress`) every data-subject request
  (`/v1/staff/data-requests`, `settings:write`, audit-logged); members see
  the outcome in their own view. Test covers file → process → member view.
- **H12 — completion/reversal races.** The payment row is locked
  (`SELECT … FOR UPDATE`) before every status re-check and reversal
  decision, so two concurrent verifications can no longer both post.
- **H14 — expenses.** `approved → paid` now works (the old guard demanded
  `submitted` for every decision), paying posts a balanced ledger entry
  (draft → lines → post), the decision-maker is resolved from the session
  (the body no longer carries the approver), and nobody approves or pays
  their own request (the requester is also resolved from the session — a
  client-supplied requester would have bypassed the guard).
- **H15 — welfare disbursements.** Refused on resolved/closed cases, capped
  at the case's requested amount (cumulative check), approver resolved from
  the session, and every disbursement posts a balanced WELFARE ledger entry.
- **H16 — automations stopped after day one.** Every daily run now enqueues
  TOMORROW's job (dated, idempotent). The first attempt of this fix had the
  dedup date and the run time disagree — the worker would have claimed the
  row immediately and looped; caught and fixed before commit.
- **H19 — visitor numbering.** Numbers came from COUNT(current visitors) —
  converting a visitor lowered the count and forced duplicate numbers
  (permanent registration failure). Both member and visitor numbers now
  come from a per-tenant counter row bumped atomically
  (`tenant_membership_counters`). Test: convert a visitor, register another.
- **H20 — campaigns.** The channel is now honoured: EMAIL campaigns are
  really delivered through the SMTP adapter (per-recipient
  sent/queued/failed/skipped_no_email_account statuses, campaign only
  reaches `sent` when the sends complete); SMS is refused honestly at
  creation (no provider is integrated) instead of being marked sent.
- **M7 — forged failure callbacks.** In live mode a FAILURE claim is also
  provider-verified: if Safaricom's status query says SUCCESS, the claim is
  held (and audited) — a forged failure can no longer destroy a paid
  member's receipt. Test: contradicting stub proves the payment stays
  `initiated`.
- **M10 — key versioning/rotation.** `ENCRYPTION_KEY_V2` seals new
  confidential payloads with a versioned, scrypt-derived key (`v2:`
  prefix). Deploy the API with the new key, then run
  `pnpm --filter @church-connect/database rotate-encryption-key` with
  `DATABASE_OWNER_URL`, the old `ENCRYPTION_KEY`, and `ENCRYPTION_KEY_V2`.
  The script re-wraps legacy MFA, pastoral, safeguarding and M-Pesa values
  in batches, verifies no v1 rows remain, and is safe to rerun. Keep the old
  key until it reports zero remaining payloads; backup files still use
  `ENCRYPTION_KEY` and need their own retention/rotation plan.

Also closed from the audits' remainders: CI gained a dependency audit
(`pnpm audit --prod --audit-level high`) and the mobile app's typecheck;
the Terraform README no longer describes resources it does not create (the
namespace is what it provisions; database/media/DNS are documented to their
real homes).

**Verified as genuinely fixed earlier (spot-checked in code this round):**
C1, C2, C4, C5 (CVE + secret + labelled placeholder giving), C7, H1-H4,
H6-H13 (including the reversal-leg conversation binding and retry-match
ordering), H17-H23, M1-M6, M8, M9, M11-M14, N1-N13, the technical re-audit's
N1-N7, and the second audit's reversal/monitoring/CI/backup mediums.

**Still external (release gates, not code):** the independent penetration
test, a live M-Pesa sandbox test with real Daraja credentials, ODPC
registration — and per-deployment values: SMTP credentials, real secrets,
and (optionally) `ENCRYPTION_KEY_V2` for key rotation.

## Technical re-audit (latest)

Every finding from the re-audit of this upload is closed, and each is
verified the way the auditor verified it — including a new drill that
runs install, backup and restore as the RESTRICTED owner (the way
Compose configures it), which previously no check exercised:

- N1: the compiled migrate step now resolves drizzle/ + policies/ in the
  image layout (`scripts/env.ts` walks up to the real package root), and
  the Compose migrate service sets `DEMO_MODE=false` explicitly (the
  config layer defaults it to `true`, which production validation refuses).
  The restricted-owner drill reproduces BOTH: without DEMO_MODE the
  shipped step refuses; with it, it succeeds.
- N2: the backup refuses to run under a role that cannot bypass
  row-level security (a superuser-or-BYPASSRLS check) — no more silently
  truncated backups. The drill backs up as church_owner and compares
  per-table row counts against the superuser's view: all 2,620 rows,
  identical.
- N3: church_owner is created CREATEROLE + CREATEDB + BYPASSRLS (still
  NOT a superuser) — role sync and policy application succeed under it.
- The restore drill was ALSO made owner-compatible: FK cycles load with
  deferrable constraints inside one transaction (instead of the
  superuser-only `session_replication_role`), user triggers are disabled
  around the load, and the restore now TRUNCATEs first (the round-5 role
  sync pre-populates permissions; merging produced dangling role
  references — caught by the new drill).
- N4: an SMTP adapter (nodemailer) delivers verification, password-reset
  and staff-invitation emails (`SMTP_URL`, `MAIL_FROM`, `APP_URL`);
  production refuses those flows loudly when no transport is configured;
  dev/test log recipient+subject (never token links) and a capture
  transport asserts delivery end to end (mail.test.ts).
- N5: the MFA-required list now names real permission keys — including
  the sensitive READS (pastoral, prayer, welfare, children,
  safeguarding, giving, accounting, expenses). mfa-required.test.ts
  proves every key exists in the catalog and every confidential role is
  gated.
- N6: Compose passes `API_INTERNAL_URL` as the web image's BUILD
  argument (Next.js serialises rewrites into routes-manifest at build
  time).
- N7: `fsGroup: 1000` on the sermon-storage and backup-storage volumes
  (and a runAsUser security context on the backup CronJob).
- Smaller gaps: role changes now check the TARGET's current privileges
  (an administrator can no longer demote a senior pastor); the web proxy
  no longer forwards /api/v1/metrics; migrations run as an API
  initContainer at the API's own pinned image tag (plain `kubectl apply`
  ordering is guaranteed); CI builds and boots the full container stack
  against an empty database plus a lint job (eslint flat config, 0
  errors); the register's push-relay contradiction is reconciled.

Still external (unchanged): independent penetration test, live M-Pesa
sandbox test, ODPC registration — release gates, not code.

## Audit round 5 — follow-up report (latest)

Follow-up audit (24 December 2026): "much better, but still do not deploy."
All four R-priorities, every newly confirmed fault and the reachable
earlier remainders are implemented and tested (168 checks green, both
drills pass):
- R1 closed: MFA completion is recorded ON THE SESSION (sessions.mfa_verified_at,
  migration 0011) when the TOTP code is verified; refresh and tenant-select
  copy the SESSION's value — enrolment alone never grants it. Regression
  test: a no-MFA refresh cannot mint mfaVerified.
- R2 closed: an idempotent, non-destructive permission/role sync runs on
  EVERY migrate (role-sync.ts); staff:manage/staff:read reach upgraded
  databases; onboarding uses the sync (no demo-church role copying, no
  is_demo owner, argon2id one-time password); the seed refuses to run in
  production. Covered by the new role-sync test file.
- R3 closed: compose runs the production way — a db-init step creates the
  non-superuser church_owner role, migrate and the API connect via
  church_app, full-length secrets; the web image starts Next.js from
  apps/web.
- R4 closed: turbo.json passes the deployment env through (globalEnv, the
  turbo-2.x spelling — passThroughEnv is rejected by this version); the
  browser-test workflow creates and connects as church_app.
- N5 closed: the Safaricom allowlist moved to a dedicated callback-path
  Ingress; the main Ingress serves the web app and API normally.
- C1 closed: without Daraja credentials production REFUSES money traffic
  (initiate, callbacks, reconciliation and reversals) instead of trusting
  simulated callbacks;
  no environment flag can enable simulated money traffic in production.
- C2 closed: KES STK prompts are whole shillings — the donation records
  the CHARGED amount, so prompt, callback and ledger agree.
- N2 closed: journal re-dated to ≤ today, and migrate re-aligns recorded
  hashes to the current journal so upgrades from every earlier upload
  apply cleanly (verified by the upgrade drill).
- Newly confirmed faults closed: invitations set real session cookies;
  H21 invoices skip idempotently without aborting (ON CONFLICT DO NOTHING);
  M8 grants DELETE on rate_limit_counters and clean-ups log failures; the
  lockout gives a fresh grace after expiry (re-lock needs 5 new wrong
  passwords); H11 callbacks are retryable (recorded 'received' → 'processed'
  only after the outcome is durable, rolled back on error); H8 audit-logs
  finance, care and member edits; N6 restore requires DATABASE_URL; N11
  gates every hash/verify site; guard-refused requests are counted in the
  metrics; H7 rejects control characters in redirects; M5 re-swept (only
  non-uuid :slug params remain, looked up by value); M6 rate-limits the
  member STK route; M13 adds the child_checkins_active_uq partial index
  (one ACTIVE check-in per child per day, 409 on duplicates) and bounds
  the attempt counter; H12 receipt numbering is computed at insert time.

*Superseded — every code item in this list is closed; see "Re-audit of the
two former audits (latest)" below. The independent penetration test remains
a release gate.*

## Audit round 4 — re-audit pass (latest)

A line-by-line verification of the fourth audit report against the code
found nine remaining items; all are now implemented and tested:
- Monitoring remainder: `/v1/metrics` is restricted at the edge to the
  scraper's CIDR (dedicated Ingress path, placeholder documented).
- H13 closed: journal_lines triggers now cover INSERT — no new lines on a
  posted entry (regression-tested).
- C4 closed: onboarding refuses to delete an existing church/user unless
  `ONBOARD_OVERWRITE=<slug>` is set explicitly.
- C7 closed: pre-deploy migration Job added to k8s (Helm pre-install hook);
  compose gained a one-shot migrate service the API waits on, and its image
  paths now point at the real Dockerfiles.
- M14 closed: backups read every table inside ONE REPEATABLE READ, READ
  ONLY transaction (single consistent snapshot); restore refuses to DROP
  any target whose name is not a scratch/drill database.
- M5 closed: every `:id` route parameter (62 sites) is uuid-validated.
- H22 closed: the web client silently refreshes once on a 401 and replays
  the request — sessions no longer end at access-token expiry.
- H23 closed: launching the mobile app offline keeps the stored session and
  cached data; only a definitive auth rejection signs the device out.
- C5 (CVE half): Next.js upgraded 15.5.4 → 15.5.31 (patched 15.5.x line);
  production web build verified. The public giving page remains a
  placeholder until per-tenant paybills (C6).

*Superseded — closed across later rounds; see the sections below and
"Re-audit of the two former audits (latest)". The independent penetration
test remains a release gate.*

## Audit round 4 remediation (previous)

**New faults fixed (all 13 + 4 mediums, 162 checks green incl. a new
N-fault regression battery):**
- N1: API compiles again (return type carried the extra field; CI already
  type-checks on every push).
- N2: journal timestamps restored to the values existing installs recorded;
  0009/0010 stamped later — an UPGRADE DRILL from the previous release is
  now a repeatable script (`verify-upgrade.ts`) and passes.
- N3: staff management requires the new `staff:manage` permission
  (owner-level); self-changes are refused; ownership is never grantable
  through staff routes.
- N4: accepting an invitation for an EXISTING account requires that
  account's password and links the membership WITHOUT issuing a session —
  an inviter can no longer sign in as anyone (or bypass their MFA). The
  invitation is consumed only after ownership is proven.
- N5: the Safaricom edge allowlist moved to a dedicated callback-only
  Ingress — it can never gate the web app or the API; the sample IP is gone.
- N6: restore drills bootstrap the role in create-only mode (never ALTER an
  existing server role) and reuse the environment's real password.
- N7: staff deactivation removes THIS church's membership + roles only —
  the global account survives (no cross-church lockout).
- N8: the lock is checked BEFORE any password work (no wrong→401/right→429
  oracle) and re-locks after expiry (counter ≥ threshold, not =).
- N9: raw tokens are never logged in any environment; dev/test delivery is
  the API response; production responses stay uniform. Web pages added:
  forgot-password, reset-password, accept-invite (+ existing verify-email).
- N10: MFA enforcement now WORKS — the access token carries `mfaVerified`
  and the tenant-scope guard (where permissions are already loaded under
  RLS context) blocks sensitive routes in production until MFA is active;
  login, /me and the self-scoped MFA enrollment routes stay reachable, so
  privileged users are never locked out.
- N11: concurrent scrypt hashing is bounded to 2 (≈256 MiB), the dummy
  hash for unknown emails is cached at the CURRENT work factor (no timing
  oracle), pod limits raised to 1Gi.
- N12: the ledger triggers allow FK-cascade deletes (tenant offboarding
  with ledger rows works again — regression-tested) while direct updates/
  deletes still raise.
- N13: mobile registration handles the verify-then-sign-in flow (dev:
  verify+login automatically; production: check-email notice).
- Mediums: reversal retries match the LIVE attempt (a failed row can no
  longer swallow a genuine result) and results without a stored conversation
  binding are held, never applied; request counters now include FAILED
  requests (recorded on the response 'finish' event) with CUMULATIVE
  histogram buckets; CI pnpm pins derive from packageManager; image builds
  compile the workspace dependency graph (the backup script is in the image).
- Earlier quick wins: stale-case automation rule queries a real column
  (H17), expired rate-limit windows are pruned (M8), NODE_ENV must be set
  explicitly (M11), worker ticks survive database errors (H18), login
  redirect is same-origin only (H7), web app ships CSP + frame protection
  (H6).

## Audit round 3 remediation (previous)

**Shipped and tested (106 API checks green, 16 new):**
- Fresh-install migrations: the runtime role is bootstrapped BEFORE the
  schema (empty-database `pnpm db:migrate` verified against a throwaway
  cluster) with its password sourced from the deployment's DATABASE_URL.
- Production images: API runtime carries its dependency graph (booted and
  health-checked from the exact image layout); web image builds with a
  real `public/` and bakes the API proxy via `API_INTERNAL_URL` build arg.
- Ingress routes the API host (M-Pesa callbacks, mobile apps) with TLS;
  sermon media lives on a shared RWX PersistentVolumeClaim.
- Staff management (C8): invite (hashed single-use tokens) → accept → role
  assignment → suspend → reactivate → deactivate, all permission-gated and
  audit-logged; suspended/deactivated staff lose access immediately.
- Automation rules PATCH/DELETE permission-gated (settings:write).
- Sermon audio gate: MIME + extension + size + magic-byte checks; public
  streaming forced to sniffed audio with nosniff + CSP sandbox (HTML
  uploads rejected, legacy non-audio served as downloads).
- Ledger immutability at the DATABASE level: DELETE revoked from the
  application role, triggers freeze posted rows (draft→posted and
  posted→reversed transitions only).
- Per-request session checks: logout, refresh replay, suspension and
  password changes kill access tokens immediately.
- X-Forwarded-For trusted ONLY from TRUSTED_PROXIES (default: off).
- Account security: email verification on registration, account lockout
  (5 failures / 15 min), password change + reset with global session
  revocation, uniform anti-enumeration responses.
- TOTP replay prevention; scrypt N=2^17; privileged roles require MFA in
  production.
- Atomic refresh rotation with replay detection (session revoked).
- Request-body validation on all previously-raw finance/care/events/
  visitor/discipleship routes.
- Prometheus `/v1/metrics` exposition matching the shipped alert rules
  (previously the rules referenced metrics that were never emitted).
- Backups are AES-256-GCM encrypted + nightly Kubernetes CronJob with
  14-day retention (off-site copy documented as the operator step).
- `/docs` (Swagger) disabled in production unless `ENABLE_SWAGGER=true`.
- Onboarding script generates one-time random owner passwords; the demo
  app refuses to run in production without a real SESSION_SECRET.

## R2c + R3 status (previous)

**Shipped and tested (59 API tests green):**
- TOTP MFA (RFC 6238, encrypted secrets, backup codes, brute-force lockout) on web + mobile + API.
- Expo push notifications: device registry (`POST/GET/DELETE /me/devices`), injectable relay, campaign + automation fan-out (title/body only), dead-token purge. Set `EXPO_PUSH_ACCESS_TOKEN` to enable live delivery; without it pushes are honestly skipped.
- Automations rules engine: `automation_rules` (tenant RLS), triggers `visitor_followups_overdue | giving_lapsed | pastoral_case_stale`, recipients owner/assigned/pastors, daily idempotent runs + device push; built-in default rule preserved when none configured.
- Branch analytics: `GET /analytics/branches` + `/admin/branches` comparison page.
- Permission-aware assistant: `POST /assistant/ask` — deterministic intent catalog, each gated by the caller's own permission set; refuses with the exact permission name. Admin portal gets a floating panel.
- Playwright E2E specs (`apps/web/e2e/portal.spec.ts` + config) — provided; run against the local stack after `npx playwright install chromium`.

**Not done in this pass:** live browser E2E run and screenshot pass (step budget); no MFA on the demo accounts by default.
