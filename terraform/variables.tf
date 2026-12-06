variable "project_id" {
  description = "The Google Cloud Platform (GCP) Project ID"
  type        = string
}

variable "region" {
  description = "The GCP Region for Cloud Run & Artifact Registry"
  type        = string
  default     = "us-central1"
}

variable "service_name" {
  description = "Cloud Run service name"
  type        = string
  default     = "traitorous"
}

variable "artifact_repository_id" {
  description = "Artifact Registry repository ID"
  type        = string
  default     = "diplomacy-repo"
}

variable "container_image" {
  description = "Full container image URL. If left blank, defaults to <region>-docker.pkg.dev/<project_id>/<artifact_repository_id>/<service_name>:latest, where the CI workflow and scripts/deploy.* push"
  type        = string
  default     = ""
}

variable "supabase_url" {
  description = "Supabase project URL (https://<project-ref>.supabase.co)"
  type        = string
  default     = ""
}

variable "supabase_anon_key" {
  description = "Supabase anon/public API key"
  type        = string
  default     = ""
  sensitive   = true
}

variable "supabase_service_role_key" {
  description = "Supabase service_role API key. Game persistence stays off without it: the backend never uses the anon key"
  type        = string
  default     = ""
  sensitive   = true
}

variable "supabase_jwt_secret" {
  description = "Supabase JWT Secret for cryptographic admin authorization"
  type        = string
  default     = ""
  sensitive   = true
}

variable "frontend_origin" {
  description = "Allowed CORS origin when ENVIRONMENT=production (e.g. https://traitoro.us)"
  type        = string
  default     = ""
}

variable "custom_domains" {
  description = "Optional custom domains mapped to the Cloud Run service (requires prior Google domain verification)"
  type        = list(string)
  default     = []
}

variable "internal_tick_secret" {
  description = "Shared bearer secret authorizing POST /api/internal/tick-deadlines from Supabase pg_cron + pg_net"
  type        = string
  default     = ""
  sensitive   = true
}

variable "enable_map_studio" {
  description = "Enable the Map & Nation Creator Studio UI and /api/studio/maps/* endpoints"
  type        = bool
  default     = false
}
