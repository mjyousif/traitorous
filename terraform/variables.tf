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

variable "aws_access_key_id" {
  description = "AWS IAM access key ID for Amazon SES turn emails (#494). Empty leaves turn emails off."
  type        = string
  default     = ""
  sensitive   = true
}

variable "aws_secret_access_key" {
  description = "AWS IAM secret access key for Amazon SES turn emails (#494). Empty leaves turn emails off."
  type        = string
  default     = ""
  sensitive   = true
}

variable "aws_ses_region" {
  description = "AWS region for Amazon SES (default us-east-1)."
  type        = string
  default     = "us-east-1"
}

variable "public_app_url" {
  description = "The site's public URL, used for links in turn emails (e.g. https://traitoro.us). Empty leaves turn emails off."
  type        = string
  default     = ""
}

variable "turn_email_from" {
  description = "Sender of turn emails. Empty uses Traitorous <turns@mail.traitoro.us>."
  type        = string
  default     = ""
}

variable "enable_map_studio" {
  description = "Enable the Map & Nation Creator Studio UI and /api/studio/maps/* endpoints"
  type        = bool
  default     = false
}

variable "enable_aero_theme" {
  description = "Offer the Frutiger Aero interface theme in Display Settings"
  type        = bool
  default     = false
}
