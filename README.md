# Church Connect

**An open-source, multi-tenant church management and digital ministry platform.**

Church Connect is a complete church operations platform — membership, attendance, giving with a double-entry ledger, pastoral care, children's ministry with safeguarding, media, discipleship, communication, and a SaaS owner console — built as a reusable product. The first tenant is **HKM Ministries** (Kenya), but nothing about any specific church is hardcoded: every church is a tenant with its own branding, roles, branches, funds and configuration.

The platform ships five connected experiences on one shared backend:

| Experience | Route | Who it serves |
| --- | --- | --- |
| Public church website | `/` | Visitors, sermons, events, giving |
| Church administration portal | `/admin` | Administrators, secretaries, finance |
| Pastor & leadership portal | `/pastor` | Senior/assistant/branch pastors |
| Platform owner console | `/platform` | The SaaS operator (multi-church) |
| Member mobile app | `apps/mobile` (Expo) | Members on Android & iOS |


> **Quick demo:** run the whole product (public site + all three portals + login,
> with two seeded church workspaces) as a single process with no external
> services — see [`apps/demo`](apps/demo/README.md).

> A platform administrator does **not** automatically gain access to church-confidential records (giving histories, pastoral cases, children's data). Those live in separate access domains with explicit permissions.

## Guiding constraints

1. **100% open-source stack.** Every tool, library and service used by this project is open source (see the table below).
2. **Multi-tenant by construction.** Shared-schema PostgreSQL with row-level security *and* application-level tenant guards. Tenant identity is always derived from verified credentials — never from client input.
3. **Financially accountable.** Fixed-precision money, an immutable double-entry ledger, balanced-posting enforcement, reversal entries, and idempotent payment callbacks behind a provider abstraction.
4. **No fake features.** Every screen is backed by real endpoints and a real database. Anything not yet implemented is listed as such in the [implementation status register](docs/production/README.md).

## Technology (all open source)

| Component | Technology | License |
| --- | --- | --- |
| Language | TypeScript | Apache-2.0 |
| Web frontend | Next.js (App Router) + React | MIT |
| Styling & UI | Tailwind CSS + custom component library | MIT |
| Backend | NestJS | MIT |
| API contract | REST + OpenAPI/Swagger | Apache-2.0 |
| Database | PostgreSQL 17 | PostgreSQL License |
| ORM & migrations | Drizzle ORM + drizzle-kit | Apache-2.0 |
| Authentication | First-party JWT (jose) + scrypt password hashing | MIT |
| Authorization | Custom RBAC + ABAC permission engine | MIT (in-repo) |
| Validation | Zod | MIT |
| Background jobs | PostgreSQL-backed queue (SKIP LOCKED) | MIT (in-repo) |
| Logging | Pino structured JSON logs | MIT |
| Object storage | Local filesystem driver behind an S3-compatible interface | MIT (in-repo) |
| Mobile | React Native + Expo (Expo Router) | MIT |
| Monorepo | pnpm workspaces + Turborepo | MIT |
| Testing | Vitest + Playwright | MIT |

Notes on deliberate substitutions (all documented in [docs/architecture/overview.md](docs/architecture/overview.md)):

- **Payments** use a provider abstraction with a built-in *simulated* mobile-money/cash provider for development. Live gateways are added per-deployment as configured adapters; no proprietary service is referenced or required by the codebase.
- **Jobs & cache** use a PostgreSQL-backed queue instead of an external broker in development, with the same interface a Redis-compatible broker adapter would implement.

## Repository layout

```
church-connect/
├── apps/
│   ├── web/                 # Next.js: public site + admin + pastor + platform portals
│   ├── api/                 # NestJS backend (REST, /v1, OpenAPI at /docs)
│   ├── demo/                # Self-contained single-port demo deployment (own npm graph)
│   └── mobile/              # Expo member app (own install graph)
├── packages/
│   ├── database/            # Drizzle schema, migrations, RLS policies, seeds
│   ├── auth/                # Password hashing, JWT sessions, token utilities
│   ├── permissions/         # Permission catalog, role templates, guards
│   ├── validation/          # Shared Zod schemas + money helpers
│   ├── types/               # Shared TypeScript types & enums
│   ├── config/              # Environment configuration
│   ├── api-client/          # Typed API client (web + mobile)
│   ├── ui/                  # Shared web component library
│   └── design-system/       # Design tokens & tenant theming
├── docs/
│   ├── architecture/        # System design documents
│   └── production/          # Controlled implementation-status register
├── infrastructure/          # Compose files, deployment manifests
└── .github/workflows/       # CI
```

## Quickstart

Prerequisites: Node.js 20+ and pnpm 10+ (`corepack enable`).

```bash
pnpm install                 # install workspace dependencies
pnpm db:up                   # start an embedded PostgreSQL 17 (no other services needed)
pnpm db:migrate              # apply schema migrations + RLS policies
pnpm db:seed                 # seed two demo tenants (HKM Ministries + Living Word Chapel)
pnpm dev:api                 # NestJS API on http://localhost:4000 (docs at /docs)
pnpm dev:web                 # Next.js app on http://localhost:3000
```

Everything runs locally with zero external services — the database is a real PostgreSQL 17 instance downloaded and managed as an npm dependency.

### Demo accounts (seeded)

| Role | Email | Password | Portal |
| --- | --- | --- | --- |
| Platform administrator | platform@churchconnect.dev | Demo!1234 | `/platform` |
| HKM church owner | owner@hkm_ministries.dev → see seed output | Demo!1234 | `/admin`, `/pastor` |
| HKM administrator | admin@hkm.example | Demo!1234 | `/admin` |
| HKM treasurer | treasurer@hkm.example | Demo!1234 | `/admin` (finance) |
| HKM children's worker | children@hkm.example | Demo!1234 | `/admin` (children) |
| HKM senior pastor | seniorpastor@hkm.example | Demo!1234 | `/pastor` |
| HKM branch pastor | pastor@hkm.example | Demo!1234 | `/pastor` |
| HKM member | member@hkm.example | Demo!1234 | mobile app |
| Living Word Chapel owner | owner@livingword.example | Demo!1234 | `/admin` |

Exact addresses are printed by `pnpm db:seed` and listed on the login page in demo mode. The seeded second tenant exists to prove tenant isolation end-to-end.

## Multi-tenant security model

- Every tenant-owned row carries `tenant_id`; composite foreign keys make cross-tenant references impossible at the schema level.
- Row-level security policies scope every query to `current_setting('app.tenant_id')`, set per-transaction by the API from the user's **verified membership**.
- The application connects as a restricted database role; only migrations run as the owner.
- Automated cross-tenant isolation tests run against the real database in CI.

See [docs/architecture/multi-tenancy.md](docs/architecture/multi-tenancy.md).

## Documentation

- [Architecture overview](docs/architecture/overview.md)
- [Multi-tenant model & RLS](docs/architecture/multi-tenancy.md)
- [Permission model](docs/architecture/permissions.md)
- [Financial integrity rules](docs/architecture/finance.md)
- [API reference](http://localhost:4000/docs) (generated OpenAPI, when running locally)
- [Implementation status register](docs/production/README.md) — the honest list of what works today
- [Final acceptance report](docs/production/ACCEPTANCE.md) — every acceptance criterion, verified status and evidence
- [Operations runbook](docs/production/OPERATIONS.md) — deployment, backups, monitoring, incidents
- [Security & data protection plan](docs/production/SECURITY.md)
- [Kenya readiness & DPIA](docs/production/KENYA-READINESS.md)

## Status

Under active phased development. Each phase is a clean, pushed commit series on `main`:

| Phase | Scope | Status |
| --- | --- | --- |
| 0 | Monorepo bootstrap, CI, docs | Done |
| 1 | Database, RLS multi-tenancy, auth, permissions, API core | Done |
| 2 | Web foundation: public site, portals, dashboards | Done |
| 3 | People & operations (members, attendance, events…) | Done |
| 4 | Finance engine & double-entry accounting | Done |
| 5 | Pastoral care, prayer, welfare, children & safeguarding | Done |
| 6 | Digital ministry: sermons, discipleship, comms, worship, public site | Done |
| 7 | Member mobile app (Expo) & member self-service API | Done — push notifications pending |
| 8 | SaaS commercial platform: tenant lifecycle, subscriptions, export/offboarding, audit, analytics, automation | Done — self-registration & invoices pending |
| 9 | Release hardening: security, backups + tested restore, containers/K8s, monitoring, docs, onboarding test | Done — pen-test & live M-Pesa credentials pending |

See [docs/production/README.md](docs/production/README.md) for module-level detail and known limitations.

## License

[MIT](LICENSE)
