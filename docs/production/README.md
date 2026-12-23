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
| Admin portal shell + dashboard | Implemented | KPIs backed by real queries |
| Pastor portal shell | Implemented | Simpler leadership surface |
| Platform console shell | Implemented | Platform-scope guard |

## Later phases

Populated as phases land. See the repository's phase commits and the README status table.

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
