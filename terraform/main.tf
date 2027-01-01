terraform {
  required_version = ">= 1.5.0"
  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 7.7"
    }
  }
}

provider "google" {
  project = var.project_id
  region  = var.region
}

# 1. Enable required Google Cloud APIs
resource "google_project_service" "cloud_run" {
  service                    = "run.googleapis.com"
  disable_on_destroy         = false
  disable_dependent_services = false
}

resource "google_project_service" "artifact_registry" {
  service                    = "artifactregistry.googleapis.com"
  disable_on_destroy         = false
  disable_dependent_services = false
}

resource "google_project_service" "logging" {
  service                    = "logging.googleapis.com"
  disable_on_destroy         = false
  disable_dependent_services = false
}

resource "google_project_service" "monitoring" {
  service                    = "monitoring.googleapis.com"
  disable_on_destroy         = false
  disable_dependent_services = false
}

# 2. Artifact Registry Docker Repository with automated cleanup policies to prevent storage billing creep
resource "google_artifact_registry_repository" "app_repo" {
  depends_on    = [google_project_service.artifact_registry]
  location      = var.region
  repository_id = var.artifact_repository_id
  description   = "Docker repository for Traitorous 1901 serverless container"
  format        = "DOCKER"

  cleanup_policy_dry_run = false

  # Retain the 5 most recent image versions regardless of age
  cleanup_policies {
    id     = "keep-recent-versions"
    action = "KEEP"
    most_recent_versions {
      keep_count = 5
    }
  }

  # Prune untagged intermediate layer images
  cleanup_policies {
    id     = "delete-untagged"
    action = "DELETE"
    condition {
      tag_state = "UNTAGGED"
    }
  }

  # Prune tagged images older than 30 days (unless retained by keep-recent-versions)
  cleanup_policies {
    id     = "delete-old-tagged"
    action = "DELETE"
    condition {
      tag_state  = "TAGGED"
      older_than = "2592000s" # 30 days
    }
  }
}

# 3. Google Cloud Run Service (Serverless, True Scale-to-Zero)
locals {
  # Default image path in Artifact Registry
  default_image = "${var.region}-docker.pkg.dev/${var.project_id}/${var.artifact_repository_id}/${var.service_name}:latest"
}

resource "google_cloud_run_v2_service" "diplomacy_service" {
  name                 = var.service_name
  location             = var.region
  ingress              = "INGRESS_TRAFFIC_ALL"
  default_uri_disabled = true

  depends_on = [google_project_service.cloud_run]

  template {
    # WebSockets count as one request, so this is how long one can stay open (the default is 300s).
    timeout = "3600s"

    # Open WebSockets and HTTP requests share these slots on the one instance (the default is 80).
    # Keep it above MAX_WS_CONNECTIONS_GLOBAL (backend/security/ws_limits.py) and equal to
    # --concurrency in .github/workflows/ci.yml. 1000 is Cloud Run's maximum.
    max_instance_request_concurrency = 1000

    scaling {
      min_instance_count = 0 # Scales to zero when idle ($0 idle cost)
      max_instance_count = 1 # Games live in this one process: a second instance would overwrite them
    }

    containers {
      image = var.container_image != "" ? var.container_image : local.default_image

      ports {
        container_port = 8080
      }

      resources {
        limits = {
          cpu    = "1"
          memory = "512Mi"
        }
        cpu_idle          = true # Only pay for CPU during active HTTP requests
        startup_cpu_boost = true # Boost CPU during cold starts to slash startup latency
      }

      # Terraform owns this whole list: a variable set by hand in the console is removed on the
      # next apply, so put every value here. PORT is left out because Cloud Run reserves it and
      # sets it from the container port. An empty value is treated as unset by the backend.

      env {
        name  = "VITE_SUPABASE_URL"
        value = var.supabase_url
      }

      env {
        name  = "VITE_SUPABASE_ANON_KEY"
        value = var.supabase_anon_key
      }

      env {
        name  = "SUPABASE_URL"
        value = var.supabase_url
      }

      # Only ever the service role key. Without it persistence stays off: RLS gives the anon key
      # zero rows, which would make every saved game look deleted.
      env {
        name  = "SUPABASE_KEY"
        value = var.supabase_service_role_key
      }

      env {
        name  = "SUPABASE_SERVICE_ROLE_KEY"
        value = var.supabase_service_role_key
      }

      env {
        name  = "SUPABASE_JWT_SECRET"
        value = var.supabase_jwt_secret
      }

      env {
        name  = "FRONTEND_ORIGIN"
        value = var.frontend_origin
      }

      env {
        name  = "INTERNAL_TICK_SECRET"
        value = var.internal_tick_secret
      }

      # Turn emails (#494) stay off until AWS SES credentials and the public site URL are set.
      env {
        name  = "AWS_ACCESS_KEY_ID"
        value = var.aws_access_key_id
      }

      env {
        name  = "AWS_SECRET_ACCESS_KEY"
        value = var.aws_secret_access_key
      }

      env {
        name  = "AWS_SES_REGION"
        value = var.aws_ses_region
      }

      env {
        name  = "PUBLIC_APP_URL"
        value = var.public_app_url
      }

      env {
        name  = "TURN_EMAIL_FROM"
        value = var.turn_email_from
      }

      env {
        name  = "ENABLE_MAP_STUDIO"
        value = tostring(var.enable_map_studio)
      }

      env {
        name  = "ENABLE_AERO_THEME"
        value = tostring(var.enable_aero_theme)
      }
    }
  }
}

# 4. Public Access (Allow unauthenticated web access to the game)
resource "google_cloud_run_v2_service_iam_member" "public_access" {
  project  = var.project_id
  location = var.region
  name     = google_cloud_run_v2_service.diplomacy_service.name
  role     = "roles/run.invoker"
  member   = "allUsers"
}

# 5. Optional Custom Domain Mappings
resource "google_cloud_run_domain_mapping" "custom_domains" {
  for_each = toset(var.custom_domains)
  location = var.region
  name     = each.value

  metadata {
    namespace = var.project_id
  }

  spec {
    route_name = google_cloud_run_v2_service.diplomacy_service.name
  }

  depends_on = [google_cloud_run_v2_service.diplomacy_service]
}
