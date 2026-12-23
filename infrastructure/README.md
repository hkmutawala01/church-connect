# Infrastructure

Development needs **no infrastructure**: an embedded PostgreSQL 17 is managed as an npm dependency (`pnpm db:up`). The files here cover running the stack with container tooling and external databases.

## Files

- `compose.yaml` — full local stack (PostgreSQL + API + Web) using your container runtime of choice. All images and tools are open source.
- `api.Dockerfile` / `web.Dockerfile` — build images for the two server applications (in `apps/api`, `apps/web`).

## Database

Production should use a managed or self-hosted PostgreSQL 17 with:

- a dedicated **owner** role for migrations only,
- a restricted **runtime** role (`church_app`) used by the API, created automatically by the policy migration,
- TLS connections and network isolation,
- scheduled, encrypted backups with tested restores.

Connection strings are supplied via environment variables (see the root `.env.example`).
