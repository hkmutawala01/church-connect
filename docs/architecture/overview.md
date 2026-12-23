# Architecture Overview

Church Connect is a **modular monolith** with independently deployable frontend applications. One backend, one business-logic layer, one database — several experiences. This document records the architectural decisions and their rationale.

## 1. System context

```
┌──────────────────────────────────────────────────────────────────────┐
│                            Clients                                   │
│  Public website   Admin portal   Pastor portal   Platform console    │
│        (Next.js — apps/web, four experience zones)                   │
│                    Member mobile app (Expo, apps/mobile)             │
└──────────────┬───────────────────────────────────────────────────────┘
               │  REST (JSON) over HTTPS — OpenAPI contract at /docs
┌──────────────▼───────────────────────────────────────────────────────┐
│                     NestJS API (apps/api, /v1)                       │
│  ┌─────────┐ ┌──────────┐ ┌───────────┐ ┌─────────┐ ┌─────────────┐  │
│  │  Auth    │ │ Members  │ │ Attendance│ │ Finance │ │ Pastoral …  │  │
│  └─────────┘ └──────────┘ └───────────┘ └─────────┘ └─────────────┘  │
│         Guards: JWT → tenant membership → permission engine          │
│         Cross-cutting: audit log, job queue, storage, notifications  │
└──────────────┬───────────────────────────────────────────────────────┘
               │  Drizzle ORM — transaction-scoped tenant context
┌──────────────▼───────────────────────────────────────────────────────┐
│        PostgreSQL 17 — shared schema, row-level security             │
│        (restricted runtime role `church_app`; owner only migrates)   │
└──────────────────────────────────────────────────────────────────────┘
```

### Why a modular monolith

A church management product is a single bounded business domain with high data coupling (members touch attendance, giving, groups, pastoral care). Microservices would add operational cost with no domain benefit. The codebase is instead organized as **domain modules** with clear boundaries (separate packages for permissions, validation, database schema per domain), so any module can be extracted later if scale demands it.

### Why five experiences on one web deployable

The admin, pastor and platform portals share a component library, design system and auth model while serving entirely different users. In this repository they are experience zones of one Next.js application (`/admin`, `/pastor`, `/platform`), which keeps shared code honest and the demo/deployment footprint small. Each zone has its own layout, navigation, route guards and permission requirements, and can be split into standalone deployments without code changes (same routes, different base paths).

## 2. Core architectural decisions

| Decision | Choice | Rationale |
| --- | --- | --- |
| Tenant model | Shared schema + `tenant_id` + PostgreSQL RLS | Cheapest to operate at hundreds of churches; isolation enforced *in the database*, not just in code. Selected tenants can later move to dedicated infrastructure without domain-model changes. |
| Tenant context | Transaction-scoped `set_config('app.tenant_id', …, true)` | Safe with connection pooling: the setting dies with the transaction and can never leak across requests. |
| DB roles | Runtime role `church_app` (RLS applies) vs owner role (migrations) | Table owners bypass RLS; the application must never connect as owner. |
| Identity | Users are distinct from members | A person may belong to multiple churches; membership is per-tenant, identity is global. |
| Auth | First-party JWT (jose, HS256) + scrypt hashing + refresh sessions in DB | Open source, no external identity server needed; revocable via session records. |
| Authorization | Permission strings (`members:write`) + role templates + scope (platform / tenant / branch) | RBAC with attribute (branch) scoping; custom roles are data, not code. |
| Money | `numeric(14,2)` columns, string/integer-cents handling, never floating point | Financial integrity; balancing enforced by the ledger service and DB constraints. |
| Payments | `PaymentProvider` interface + simulated provider | Gateways are deployment configuration; the core never references a proprietary service. |
| Jobs | PostgreSQL queue (`FOR UPDATE SKIP LOCKED`) | Open-source, transactional with the data it serves; a broker adapter can replace the driver later. |
| Files | `Storage` interface + local filesystem driver | Tenant-scoped keys; an S3-compatible driver can be added per deployment. |
| Mobile | Expo + Expo Router, shared `api-client` and `validation` packages | Native Android/iOS from one codebase; business rules are never duplicated on the client. |

## 3. Request lifecycle (tenant security)

1. Client authenticates → receives a short-lived access token (httpOnly cookie on web, secure storage on mobile) plus a refresh session.
2. Client selects (or is bound to) a tenant → token carries a `tenantId` claim **only after the server verified a membership record**.
3. On every request, `TenantGuard` re-verifies membership from the database, then opens a transaction and sets `app.tenant_id`.
4. Row-level security enforces isolation even if a query forgets a `where` clause.
5. `PermissionsGuard` checks the resolved permission set (role permissions, branch-scoped) for the target resource.
6. Mutations are recorded in the audit log with actor, tenant, resource and action.

A tenant id supplied by the client is never trusted — it is only used to *look up* a verified membership.

## 4. Data classification

| Classification | Examples | Access |
| --- | --- | --- |
| Platform data | Plans, subscriptions, tenant registry | Platform operators |
| Tenant data | Members, branches, events, attendance | Authorized church users |
| Restricted data | Counselling notes, children's records, giving identities | Explicitly permissioned users (separate permissions: `pastoral:read`, `safeguarding:read`, `finance:read`, …) |

## 5. Open-source constraint

The entire runtime and toolchain is open source: TypeScript, Next.js, React, NestJS, PostgreSQL, Drizzle, Zod, jose, Pino, Tailwind CSS, Expo, React Native, pnpm, Turborepo, Vitest, Playwright. No proprietary service is required to run, build or test the platform. External integrations (live payment gateways, SMS/email delivery, object storage) are optional adapters configured per deployment and documented as such when not configured.

## 6. Deployment shape

- **Development:** embedded PostgreSQL (npm-managed binaries), `pnpm dev:api` + `pnpm dev:web`.
- **Production:** any Linux host or container platform. `infrastructure/` contains a compose file that runs PostgreSQL + API + Web. Database migrations are versioned SQL applied by the owner role; the API never holds owner credentials in its runtime URL.
- **CI:** install → build → typecheck → tests (including cross-tenant isolation tests against a real PostgreSQL).
