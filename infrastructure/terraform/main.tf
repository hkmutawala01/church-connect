# Church Connect infrastructure. The module is cloud-neutral: it provisions
# a Kubernetes cluster reference, a managed PostgreSQL instance and an object
# storage bucket, then hands endpoints to the Kubernetes deployment.
#
# Adjust provider blocks for your target cloud — the resource shapes below
# match the common managed-PostgreSQL + bucket pattern.

terraform {
  required_version = ">= 1.8"

  required_providers {
    kubernetes = {
      source  = "hashicorp/kubernetes"
      version = "~> 2.31"
    }
  }

  # Remote state — configure per deployment. Never commit local state.
  # backend "s3" { bucket = "church-connect-tfstate" ... }
}

provider "kubernetes" {
  # Credentials come from the environment (kubeconfig or workload identity).
  config_path = "~/.kube/config"
}

locals {
  labels = {
    app         = "church-connect"
    environment = var.environment
    managed-by  = "opentofu"
  }
}

# The application is deployed via the manifests in ../k8s (kept separate so
# schema migrations can run as a pre-deploy Job rather than in-process).
# This module stays responsible for the surrounding infrastructure:

resource "kubernetes_namespace" "church_connect" {
  metadata {
    name = "church-connect"
    labels = local.labels
  }
}

# Managed database + bucket are created with the cloud provider's own
# module (e.g. postgresql-ha / S3-compatible storage) and referenced here:
#
#   database endpoint  → secret church-connect-secrets.DATABASE_URL
#   bucket endpoint    → STORAGE_* env for the API
#
# Keeping those resources in the cloud-specific layer avoids hardcoding a
# single vendor into the repository.
