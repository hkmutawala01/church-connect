output "namespace" {
  description = "Kubernetes namespace holding the platform."
  value       = kubernetes_namespace.church_connect.metadata[0].name
}

output "app_domain" {
  description = "Domain where the web app is served (configure DNS + TLS at the ingress)."
  value       = var.app_domain
}
