# Church Connect — OpenTofu (Terraform-compatible) deployment module.

OpenTofu manages the cloud resources around the Kubernetes cluster; the
application itself ships as container images applied through
`infrastructure/k8s/` (or a GitOps tool of your choice).

**Honest scope (audit C7 follow-up):** this module currently creates the
`church-connect` Kubernetes namespace ONLY. The earlier README claimed node
pools, a managed PostgreSQL instance, object storage and DNS — none of which
were in the plan. Where those pieces actually come from:

- **Database** — `infrastructure/compose.yaml` (single-host) or a managed
  PostgreSQL of your choice (the k8s manifests expect an external DB via
  `church-connect-secrets`; the restricted `church_owner` /
  `church_app` roles and migrations are created by the API image itself).
- **Media storage** — the `sermon-storage` PersistentVolumeClaim in
  `infrastructure/k8s/` (or a `StorageClass`/CSI bucket you provision).
- **DNS / TLS** — the Ingress hostnames + `church-connect-tls` secret.

Extending this module to provision those directly is deliberately left to
the deploying organisation: the cloud provider, region and sizing are
site-specific decisions we will not guess for you.

## Usage

```bash
cd infrastructure/terraform
cp terraform.tfvars.example terraform.tfvars   # fill in your values
tofu init
tofu plan
tofu apply
```

## Files

- `variables.tf` — deployment inputs (region, domain, instance sizes)
- `main.tf` — provider wiring (adjust to your cloud: the module targets a
  generic Kubernetes + managed-PostgreSQL shape and is intentionally small)
- `outputs.tf` — connection endpoints fed into Kubernetes secrets

Security notes:
- State is stored remotely and encrypted; never commit `terraform.tfstate`.
- Secrets are injected out-of-band (see k8s/church-connect.yaml).
