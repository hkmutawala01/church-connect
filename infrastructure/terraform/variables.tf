variable "environment" {
  description = "Deployment environment name (staging, production)."
  type        = string
}

variable "region" {
  description = "Cloud region for all resources."
  type        = string
}

variable "app_domain" {
  description = "Primary domain serving the web application."
  type        = string
}

variable "database_instance" {
  description = "Managed PostgreSQL instance class."
  type        = string
  default     = "db.t4g.medium"
}

variable "database_storage_gb" {
  description = "Database volume size."
  type        = number
  default     = 50
}

variable "media_storage_gb" {
  description = "Object storage size for sermon audio and documents."
  type        = number
  default     = 100
}
