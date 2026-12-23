# Operations Runbook — Church Connect

Target audience: the platform operator (deployment, upgrades, backups,
incidents). Development setup lives in the repository README.

## Environments

| Environment | Purpose | Data |
| --- | --- | --- |
| development | Local, embedded PostgreSQL (`pnpm db:up`), seeded demo data | Demo only |
| staging | Kubernetes, production-shaped, seeded or anonymized data | No real personal data |
| production | Kubernetes (`infrastructure/k8s/`) | Real member + financial data (only after the Kenya gates) |

## Deployment (production)

1. **Images** — build and push both images:
   ```bash
   podman build -f infrastructure/docker/Dockerfile.api  -t <registry>/church-connect-api:$(git rev-parse --short HEAD) .
   podman build -f infrastructure/docker/Dockerfile.web  -t <registry>/church-connect-web:$(git rev-parse --short HEAD) .
   podman push …
   ```
2. **Secrets** — create the `church-connect-secrets` secret (never commit it):
   `DATABASE_URL`, `DATABASE_OWNER_URL` (migration role), `JWT_SECRET` (32+
   chars), `ENCRYPTION_KEY` (32-byte hex).
3. **Schema** — run migrations as a pre-deploy job (the owner role is used
   ONLY here; the API never needs it at runtime):
   ```bash
   kubectl run migrate --rm -i --image=<registry>/church-connect-api:TAG -- \
     node node_modules/.bin/tsx packages/database/scripts/migrate.ts
   ```
   Policy migrations (roles, grants, RLS) apply automatically after the
   schema migrations.
4. **Rollout** — `kubectl apply -f infrastructure/k8s/` then set the new
   image tags. Readiness gates traffic on `/v1/health`.
5. **Verify** — health check, one login per portal, platform audit feed shows
   the deploy.

Rollback: redeploy the previous image tag. Schema migrations are
append-oriented; consult the migration diff before downgrading.

## Backups

- Schedule `infrastructure/backup/backup.sh` every 6 hours (systemd timer or
  cron). Retention: 28 copies.
- **Restore drill** (required gate before production data, then quarterly):
  ```bash
  DATABASE_OWNER_URL=postgres://…@db-host/postgres \
    RESTORE_FILE=/var/backups/church-connect-XXX.json.gz \
    ./infrastructure/backup/restore.sh
  ```
  The drill restores into a scratch database and verifies tenant counts,
  RLS coverage (40+ tables) and that the ledger still balances. It prints
  `drill PASSED` on success — anything else is a release blocker.
- Off-site copy: sync the backup directory to object storage with server-side
  encryption. Confirm at least one restore per quarter from the off-site copy.

## Monitoring & alerts

- Prometheus config + alert rules: `infrastructure/monitoring/`.
- Critical alerts: API down (2 min), 5xx rate > 2% (10 min), job queue
  backlog > 100 (15 min), PostgreSQL storage > 85%.
- On API down: check pods (`kubectl -n church-connect get pods`), then
  PostgreSQL connectivity, then recent deploys. Restarting pods is safe —
  the app is stateless; the database and job queue live in PostgreSQL.

## Rate limits

- Login: 10 attempts / 10 min / IP. Register: 5 / hour. Public intake
  forms: 5 / 10 min. Single-instance in-memory counters — when scaling the
  API beyond one replica, move the counters to the shared cache (the
  interface in `apps/api/src/common/rate-limit.ts` is one file).

## Incident response

1. **Contain** — if a tenant's data may be compromised, suspend the tenant
   from the platform console (access stops immediately; audit-logged).
2. **Assess** — pull the platform audit feed (`/platform/audit`) for the
   affected window; export it for the record.
3. **Notify** — Kenya data-protection obligations (see KENYA-READINESS.md)
   may require notifying the ODPC and affected individuals within 72 hours
   of a personal-data breach.
4. **Recover** — restore from backup into a scratch database first
   (restore.sh), verify, then cut over deliberately.
5. **Review** — post-incident note appended to this pack; platform audit
   entries are immutable.

## Data subject requests

Members submit deletion/export requests from the app (Settings) or the
public site (`/account-deletion`). They arrive as `data_subject_requests`
rows; the church office processes them and marks status. Exports for
offboarding run from the platform console (audit-logged).

## Routine jobs

- Daily automations (overdue follow-up reminders) run on the job queue —
  one job per day, idempotent per member. No cron needed.
- Backup pruning is automatic (28 copies).
