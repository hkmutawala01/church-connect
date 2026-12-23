# Church Connect — Demo Deployment (single app)

A **self-contained, single-port deployment** of the Church Connect platform for
demos, evaluation and hosted previews. It runs the whole product — public
church site, login, admin portal, pastor portal and platform console — as one
Next.js application on port 3000, backed by an embedded SQLite database
(`node:sqlite`, no external services).

The full production monorepo (PostgreSQL + row-level security, NestJS API,
Expo member app) lives at the repository root. This app is the fast path:

| | Full monorepo | This demo app |
| --- | --- | --- |
| Services | PostgreSQL, Keycloak, NestJS API, 4 web apps | None — one process |
| Database | PostgreSQL with RLS multi-tenancy | SQLite with application-level tenant scoping |
| Install | `pnpm install` (workspace) | `npm install` (own lockfile) |
| Start | `pnpm dev` (ports 3000–4000) | `npm run dev` (port 3000 only) |

Every API query is scoped by the signed-in user's tenant, so multi-tenant
isolation behaves the same as in the production stack: sign in as
`owner@hkm.example` and you only ever see HKM Ministries data; sign in as
`owner@grace.example` and you only see Grace Community Church.

## Run it

```sh
cd apps/demo
cp .env.example .env       # optional: set SESSION_SECRET
npm install
npm run dev                # http://localhost:3000
```

The database file (`data/church.db`) is created and seeded automatically on
first start with two church workspaces, members, attendance, funds, gifts,
groups, care cases, prayer requests, sermons, events and announcements.
`npm run seed` resets it.

## Demo accounts (password: `Church@2026`)

| Account | Email | Portal |
| --- | --- | --- |
| Platform Administrator | `platform@churchconnect.dev` | `/platform` |
| David Mwangi — church owner | `owner@hkm.example` | `/admin` |
| Grace Wanjiru — church admin | `admin@hkm.example` | `/admin` |
| Mary Achieng — senior pastor | `pastor@hkm.example` | `/pastor` |
| Peter Kamau — finance | `finance@hkm.example` | `/admin` |
| Joseph Otieno — second church owner | `owner@grace.example` | `/admin` |

## Auth & API hardening notes

- All `/api/*` responses are JSON. A catch-all route returns a JSON 404 for
  unknown API paths, so clients never receive an HTML error page from the API
  surface (the class of bug where a login form surfaces
  `Unexpected token '<' … is not valid JSON`).
- Every route handler is wrapped in error handling that converts thrown
  application errors (400/401/403/404) and unexpected failures (500) into JSON
  with the correct status code.
- Client forms check the response `content-type` before parsing JSON and show
  a human-readable message on network or server errors.
- Sessions are HMAC-signed tokens in `httpOnly` cookies; passwords are hashed
  with `scrypt` (node:crypto) — no external auth dependency.
- M-Pesa giving is simulated through the payment-provider abstraction: the
  public form records a completed gift and returns a reference, exactly as the
  production Daraja callback flow would (no real money moves).

## Stack

Next.js (App Router, React 19) · TypeScript · Tailwind CSS v4 · node:sqlite —
all MIT/Apache-licensed open source.
