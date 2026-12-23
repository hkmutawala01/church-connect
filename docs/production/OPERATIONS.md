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
  forms: 5 / 10 min. M-Pesa callbacks: 120 / min / IP (reversal
  result/timeout callbacks: 60 / min / IP).
- Counters live in the shared PostgreSQL store (`rate_limit_counters`),
  so every API replica sees the same window. Select the single-instance
  memory store only for local development with `RATE_LIMIT_STORE=memory`.
- **Degradation policy:** if the PostgreSQL store fails, the limiter fails
  CLOSED in production (default — login → 429, M-Pesa callbacks → 503 so
  Safaricom retries; an ERROR is logged — alert on `RateLimit` errors) and
  OPEN in development (per-instance memory keeps rough protection, a flaky
  local database never blocks work). An explicit `RATE_LIMIT_FAIL_MODE`
  overrides either default. Treat limiter outages as incidents either way.

## Safaricom callback hardening (M-Pesa go-live checklist)

1. **Verification model (primary).** A success callback is only a
   notification: the API re-verifies the CheckoutRequestID against
   Daraja's own STK query before any receipt or ledger entry is posted
   (`mpesa.service.ts`). Required confirmation fields (Amount, receipt
   number) are enforced in live mode; a callback whose claim the provider
   denies or cannot yet confirm leaves the payment PENDING for the
   reconciliation sweep. This is on by design — not operator-configurable.
2. **Callback IP allowlist (defense in depth — REQUIRED).** Set
   `MPESA_CALLBACK_ALLOWED_IPS` to Safaricom's published callback IP
   ranges (comma-separated exact IPs or IPv4 CIDR blocks, e.g.
   `196.201.214.0/24, 41.90.0.1`). Requests from outside the list are
   rejected with 403. This is not optional discipline: with live M-Pesa
   credentials configured, the API REFUSES TO BOOT in production without
   the allowlist (`loadAppConfig` enforces the checklist — verified by the
   config-security test suite; the k8s manifest ships the variable).
   Unset = bypass in development/simulated mode only. Re-check the ranges
   when Safaricom publishes changes.
3. **Ingress restriction (outermost layer).** Additionally restrict the
   `/v1/payments/mpesa/*` routes to Safaricom's ASNs/IP ranges at the load
   balancer / reverse proxy. Do not rely on the allowlist alone.
4. **Reversals.** Full-amount only, one active reversal per payment; the
   ledger gets an append-only mirror entry (posted entries are never
   edited). Both callback URLs are tenant-scoped and route-verified by
   tests. Live reversals complete ONLY when Safaricom's reversal RESULT
   callback echoes the OriginatorConversationID the provider generated for
   OUR request (stored at request time) — a forged result quoting the
   transaction cannot move the ledger; keep
   `MPESA_INITIATOR_NAME` / `MPESA_SECURITY_CREDENTIAL` configured. Test a
   live reversal (and its timeout path) in the Safaricom sandbox before
   go-live.
5. **Reconciliation.** Schedule `POST /v1/finance/payments/mpesa/reconcile`
   (finance office) every 5–15 minutes; it finalises payments whose
   callbacks were missed, cancelled or timed out using Daraja's own query.

## Children's check-out (one-time pickup codes)

- Check-in issues the guardian a 6-digit code, shown exactly once; only
  the salted hash is stored. Codes expire (default 14 h,
  `CHILD_PICKUP_CODE_TTL_HOURS`) and lock after 5 wrong attempts.
- Release requires the code, and the release itself is an ATOMIC
  conditional update — two simultaneous checkouts with the same code
  release exactly once (regression-tested). Emergencies
  (lost/expired/locked code) use
  the separate `children:override` permission with a mandatory reason;
  every release is audit-logged.
- Staff training point: a name or phone number is never proof — the
  system refuses it by design.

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


## Audit round 3 deployment notes

- **Fresh installs:** `pnpm db:migrate` now works against an EMPTY database
  (runtime role bootstrapped first, password taken from DATABASE_URL —
  re-running rotate it). Verify any environment with
  `pnpm --filter @church-connect/database db:verify-fresh`.
- **Images:** build the web image with
  `--build-arg API_INTERNAL_URL=http://api.church-connect.svc.cluster.local:4000/v1`
  (the /api proxy is baked at build time). Verify image contents without
  Docker: `bash scripts/verify-image-layout.sh`.
- **Proxies:** set `TRUSTED_PROXIES` to the ingress controller's pod CIDR —
  without it X-Forwarded-For is ignored (rate limits and the Safaricom
  allowlist use the socket address).
- **Staff lifecycle:** use `/v1/staff` (invite, role change, suspend,
  deactivate). Suspended/deactivated staff lose access immediately.
- **Backups:** encrypted (AES-256-GCM, ENCRYPTION_KEY) + nightly CronJob
  with 14-day retention. OFF-SITE copy (S3/velero/rotated disks) is the
  remaining operator step.
- **Monitoring:** scrape `/v1/metrics` on port 4000; the alert rules match
  the exposed metrics exactly.
- **Docs UI:** `/docs` is disabled in production unless `ENABLE_SWAGGER=true`.
