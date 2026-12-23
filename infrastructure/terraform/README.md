# Church Connect — OpenTofu (Terraform-compatible) deployment module.

OpenTofu manages the cloud resources around the Kubernetes cluster; the
application itself ships as container images applied through
`infrastructure/k8s/` (or a GitOps tool of your choice). This module keeps
the cluster-adjacent pieces declarative: node pools, the PostgreSQL instance,
object storage for media, and DNS.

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
