# Google Cloud Serverless Deployment Blueprint (Cloud Run + Supabase)

This guide outlines how to deploy the **Traitorous** using **Google Cloud Platform (GCP)** with a true **scale-to-zero serverless architecture**, paired with **Supabase** for Authentication, cryptographically authorized host controls, and persistent PostgreSQL state tracking.

## Contents

- [1. Architectural Highlights & Zero-Cost Tier](#1-architectural-highlights--zero-cost-tier)
- [2. Setting Up Supabase & Database Migrations](#2-setting-up-supabase--database-migrations)
- [3. Automated One-Click Deployment Scripts](#3-automated-one-click-deployment-scripts)
- [4. Infrastructure as Code (Terraform)](#4-infrastructure-as-code-terraform)
- [5. Automated CI/CD Deployment (GitHub Actions)](#5-automated-cicd-deployment-github-actions)
- [6. Single-Container Multi-Stage Dockerfile](#6-single-container-multi-stage-dockerfile)
- [7. Runtime Feature Flags (Instant Toggles Without Rebuild)](#7-runtime-feature-flags-instant-toggles-without-rebuild)
- [8. Cloud Monitoring Dashboards & Endpoint Observability](#8-cloud-monitoring-dashboards--endpoint-observability)
- [9. Search Engines](#9-search-engines)

---

## 1. Architectural Highlights & Zero-Cost Tier

```mermaid
flowchart LR
    Browser["Browser<br/>React bundle + Supabase Auth JS"] -->|"HTTPS /api, WSS /ws<br/>(traitoro.us)"| CR["Cloud Run: traitorous<br/>one container, max 1 instance<br/>FastAPI + static ./static"]
    Browser -->|sign-in| Auth["Supabase Auth"]
    CR -->|"service_role key<br/>PostgREST"| DB[("Supabase Postgres<br/>games · phases · press · results · profiles")]
    CR -->|map art| Bucket["Storage: map-assets"]
    Cron["pg_cron + pg_net<br/>(only when a deadline is overdue)"] -->|"POST /api/internal/tick-deadlines<br/>Bearer INTERNAL_TICK_SECRET"| CR
    DB --- Cron
    CR -->|"stdout JSON"| Logs["Cloud Logging<br/>log-based metrics → dashboards"]
    AR["Artifact Registry<br/>diplomacy-repo"] -->|image| CR
```

| Component | Service | Cost Profile & Configuration |
| :--- | :--- | :--- |
| **Compute Runtime** | **Google Cloud Run** | **Scale-to-zero ($0 idle cost)**. Uses Google Cloud Run's free tier (2M requests/month, 360,000 vCPU-seconds, 360,000 GiB-seconds). Configured with `--min-instances 0`, `--max-instances 1` (games live in one process), `--cpu-throttling` (CPU charged only during active request processing), and `--cpu-boost` (startup CPU boost to slash cold-start delays). Includes client-side background idle disconnection to prevent abandoned browser tabs from keeping instances awake. |
| **Container Registry**| **GCP Artifact Registry** (`docker.pkg.dev` paths) | Docker repository (`diplomacy-repo`) with automated cleanup policies keeping the 5 most recent versions and deleting untagged layers to prevent storage billing creep. |
| **Adjudication Engine**| **FastAPI + DATC Adjudicator** | Runs inside Cloud Run container. Adjudicates official DATC turns deterministically in under 5ms, with GZip compression and immutable asset cache headers to minimize egress bandwidth. |
| **Authentication** | **Supabase Auth** | **Free up to 50,000 Monthly Active Users (MAU)**. Handles Email/Password, Google/Discord OAuth, Magic Links, and ES256 / HS256 JWT validation. |
| **Database & Persistence** | **Supabase PostgreSQL** | **Free 500 MB database** with Row-Level Security (RLS) and JSONB game state tracking. Automatically persists match state and turn histories across container cold starts. |
| **Infrastructure as Code**| **Terraform** | Declaratively provisions Cloud Run v2 services with startup CPU boost and Artifact Registry repositories with automated lifecycle cleanup policies. |

---

## 2. Setting Up Supabase & Database Migrations

1. Create a project at [https://supabase.com/dashboard](https://supabase.com/dashboard).
2. Under **Project Settings → API**, copy:
   - **Project URL** (`https://<project-ref>.supabase.co`)
   - **Anon Public Key** (`eyJ...`)
   - **service_role Key** (`eyJ...` under Project API Keys, for server-side persistence)
   - **JWT Secret** (under JWT Settings, if using HS256)
3. Execute database migrations in order:
   - The CI deploy job runs every file in [`supabase/migrations/`](../../supabase/migrations/) when the `DATABASE_URL` secret is set (see section 5). To run them by hand, use the same command:
     ```bash
     psql "$DATABASE_URL" -v ON_ERROR_STOP=1 --single-transaction \
       $(ls -1 supabase/migrations/*.sql | sort | sed 's/^/-f /')
     ```
     Or paste each file into the Supabase **SQL Editor**, oldest first.
   - Every file is safe to run again, and every run applies all of them. No file grants the anon key access to `multiplayer_games`, even partway through a run.
   - They provision `profiles`, `multiplayer_games`, `game_participants`, `game_phases`, `press_threads`, `press_thread_members`, `press_messages`, `press_read_cursors`, `game_results`, `game_power_results` and `map_packs`, plus the `map-assets` storage bucket and the deadline `pg_cron` job. On every game, participant, phase, press and results table, select, insert, update and delete are all `TO service_role` only. The anon and authenticated keys read no rows, and the browser reads games through the backend.
4. (Optional) In **Authentication → Providers**, enable **Google** or **Discord** OAuth for 1-click login.

---

## 3. Automated One-Click Deployment Scripts

The repository includes native automated deployment scripts that handle building, pushing, and deploying to Cloud Run with scale-to-zero configuration and persistent state tracking:

### Windows (PowerShell)
```powershell
.\scripts\deploy.ps1 -ProjectId "your-gcp-project-id" -Region "us-central1"
```
Or interactively provide Supabase secrets:
```powershell
.\scripts\deploy.ps1 -ProjectId "your-gcp-project-id" -SupabaseUrl "https://<ref>.supabase.co" -SupabaseAnonKey "eyJ..." -SupabaseServiceRoleKey "eyJ..." -SupabaseJwtSecret "your-secret"
```

### macOS / Linux / WSL (Bash)
```bash
./scripts/deploy.sh
```

Commit and push before you deploy: both scripts refuse a dirty tree or an unpushed commit (see [Deploys Come From a Public Commit](#deploys-come-from-a-public-commit)).

### What the Automated Scripts Do:
1. Runs [`scripts/check_deploy_tree.py`](../../scripts/check_deploy_tree.py), which stops the deploy unless the working tree is clean and `HEAD` is on a branch of `origin`, and prints the commit stamp the image is built with.
2. Validates that `gcloud` is authenticated and configured.
3. Ensures required GCP APIs are enabled (`run.googleapis.com`, `cloudbuild.googleapis.com`, `artifactregistry.googleapis.com`) and verifies the `diplomacy-repo` Artifact Registry repository exists.
4. Triggers **Google Cloud Build** using [`cloudbuild.yaml`](../../cloudbuild.yaml) to build the multi-stage [`Dockerfile`](../../Dockerfile) with the checked stamp as `_SHORT_SHA` (the image's `VITE_GIT_COMMIT`) and push it to `${REGION}-docker.pkg.dev/<project>/diplomacy-repo/<service>:latest`.
5. Deploys the image to **Google Cloud Run** with `--min-instances 0` (scale-to-zero), `--max-instances 1` (games live in one process, protecting budget), `--cpu-throttling` (request-based billing), `--cpu-boost` (startup CPU acceleration), and `--timeout 3600` (WebSockets stay open for an hour).
6. Sets the Supabase variables with `--update-env-vars`. Variables you set by hand on the service are kept, and a value the script doesn't have is left as it is on the service instead of being blanked.

### Deploys Come From a Public Commit
The site is AGPL-3.0, and section 13 asks that its users can get the source of the exact version running. The version badge (`VersionBadge`, in the lobby footer) shows the build's commit and links to `github.com/mjyousif/traitorous/commit/<sha>`, so every deploy must come from a commit that is on GitHub with nothing on top of it.

```mermaid
flowchart LR
    D["deploy.sh / deploy.ps1"] --> G["check_deploy_tree.py"]
    G -->|"git status --porcelain not empty"| X["Refuse (exit 1)"]
    G -->|"HEAD on no origin/* branch after fetch --prune"| X
    G -->|"clean and pushed"| S["stamp = short sha"]
    G -->|"problems + --allow-dirty"| W["Loud warning, stamp = sha-dirty"]
    S --> B["Cloud Build: _SHORT_SHA -> VITE_GIT_COMMIT"]
    W --> B
    B --> V["Badge links to the commit"]
```

- **Dirty tree**: any staged, unstaged or untracked (not git-ignored) file refuses the deploy. `gcloud builds submit` uploads those files, but they are not in the commit the badge names.
- **Unpushed commit**: the script fetches `origin` (with `--prune`, so a branch deleted or force-pushed on GitHub no longer counts) and refuses unless `git branch -r --contains HEAD` lists an `origin/*` branch. Any pushed branch will do, not only `main`.
- **Emergency override**: `./scripts/deploy.sh --allow-dirty` or `.\scripts\deploy.ps1 -AllowDirty` deploys anyway, prints a banner warning, and stamps the build `<sha>-dirty`. The badge then shows `rev <sha>-dirty` and links to the commit it was built on, with a title saying the build had local changes. Push the changes and redeploy from a clean tree as soon as you can.
- **Cloud Build**: [`cloudbuild.yaml`](../../cloudbuild.yaml) refuses a build with an empty `_SHORT_SHA`, so running `gcloud builds submit` by hand cannot ship a badge with no commit.
- **GitHub Actions** builds `github.sha` from a fresh checkout of a pushed ref, so it is clean and public by construction. **Terraform** builds nothing; it deploys whichever image `container_image` names.

### Game Persistence Needs the Service Role Key
The backend saves games only with `SUPABASE_SERVICE_ROLE_KEY` (or `SUPABASE_KEY` holding the service role key). It never falls back to the anon key: RLS gives the anon key zero rows, so the lobby sync would take every saved game for deleted. With no service role key, or with a key that is the anon key, persistence stays off and the server logs an error once at the first database call. Games then live in memory only and are lost when the instance stops.

---

## 4. Infrastructure as Code (Terraform)

For reproducible IaC management, the `terraform/` directory contains complete HashiCorp Terraform definitions:

```bash
cd terraform

# Initialize Terraform providers
terraform init

# Plan provisioning with your GCP Project ID
terraform plan -var="project_id=your-gcp-project-id"

# Apply infrastructure
terraform apply -var="project_id=your-gcp-project-id"
```

### Terraform Manifests:
- [`terraform/main.tf`](../../terraform/main.tf): Enables Cloud APIs (`run.googleapis.com`, `artifactregistry.googleapis.com`, `logging.googleapis.com`, `monitoring.googleapis.com`), provisions an Artifact Registry Docker repository with automated cleanup policies (keeping recent 5 versions and deleting untagged layers), and configures the Cloud Run v2 service with scale-to-zero, one instance, startup CPU boost, a 3600 s request timeout, `default_uri_disabled = true` (disabling the default `*.run.app` endpoint), and persistence settings.
  - The image defaults to `${var.region}-docker.pkg.dev/${var.project_id}/${var.artifact_repository_id}/${var.service_name}:latest`, matching the CI workflow and `scripts/deploy.*`. Set `container_image` if deploying a custom tag.
  - Terraform owns the service's whole environment list: a variable set by hand in the console is removed on the next `terraform apply`. `PORT` is not set, because Cloud Run reserves it. `FRONTEND_ORIGIN` (`var.frontend_origin`) is the one origin CORS allows under `ENVIRONMENT=production`; leave it empty when the frontend is served from the same container. `SUPABASE_KEY` is the service role key only.
- [`terraform/monitoring.tf`](../../terraform/monitoring.tf): Provisions 5 Google Cloud Log-Based Metrics (`google_logging_metric`) extracting structured JSON fields emitted by [`backend/telemetry.py`](../../backend/telemetry.py).
- [`terraform/dashboards.tf`](../../terraform/dashboards.tf): Provisions 3 Google Cloud Monitoring Dashboards (`google_monitoring_dashboard`) for API Endpoint Performance, Cloud Run Infrastructure & Scale-to-Zero Health, and Game Engine & Supabase Persistence.
- [`terraform/variables.tf`](../../terraform/variables.tf): Configurable parameters (`project_id`, `region`, `service_name`, container image, Supabase URL, anon key, service role key, JWT secret, `enable_map_studio` defaulting to `false`).
- [`terraform/outputs.tf`](../../terraform/outputs.tf): Emits the live Cloud Run service URL, Artifact Registry endpoint, and provisioned Cloud Monitoring Dashboard resource IDs.

---

## 5. Automated CI/CD Deployment (GitHub Actions)

The repository features an automated GitHub Actions pipeline in [`.github/workflows/ci.yml`](../../.github/workflows/ci.yml) that triggers on every push/merge to `main` (or `master`) and supports manual triggering via `workflow_dispatch`.

```mermaid
flowchart TD
    Ev["push / pull_request to main<br/>or workflow_dispatch"] --> Q["Code Quality & Linting<br/>Ruff · Biome · tsc"]
    Ev --> BT["Backend Tests (Pytest)"]
    Ev --> FT["Frontend Tests & Build Check<br/>Vitest · npm run build"]
    Ev --> MT["Supabase Migration Tests<br/>apply twice · RLS checks · live PostgREST tests"]
    Q & BT & FT & MT --> Gate{"push to main<br/>or workflow_dispatch?"}
    Gate -->|no: PR| Stop["done"]
    Gate -->|yes| Mig["Apply migrations<br/>(if DATABASE_URL)"]
    Mig --> Img["Buildx → Artifact Registry<br/>(gha layer cache)"]
    Img --> Maps["seed_maps.py<br/>(if Supabase keys)"]
    Maps --> Dep["gcloud run deploy<br/>--max-instances 1 --update-env-vars"]
    Dep --> Mon["sync_gcp_monitoring.py<br/>metrics + dashboards"]
    Mon --> Sum["Job summary with live URL"]
```

### Pipeline Execution Flow:
1. **Quality Gates**: The quality-gate jobs run on every push and pull request: Code Quality & Linting (Ruff, Biome, `tsc`), Backend Tests (`pytest`, Python 3.11), Frontend Tests & Build Check (`vitest`, `npm run build`, Node.js 22), and Supabase Migration Tests (every migration applied twice to a scratch Postgres to prove it is idempotent, trigger and RLS checks, then live FastAPI ↔ PostgREST ↔ Postgres tests). Each job has a `timeout-minutes` limit, so a hung test fails the run instead of holding it for six hours. The E2E Tests (Playwright) job (`scripts/e2e_runner.py run --all` on bundled Chromium) is switched off with `if: false` until the scenarios are stable on CI runners, so it is not a gate for now.
2. **Conditional Deployment**: The deploy job needs every quality gate and runs only on a push to `main` (or `master`) or a manual `workflow_dispatch`, never for a pull request.
3. **Migrations**: When `DATABASE_URL` (or `SUPABASE_DB_URL`) is set, runs every migration with `psql -v ON_ERROR_STOP=1 --single-transaction`. A failing migration rolls back the whole run and stops the deploy. Without the secret the step is skipped.
4. **Direct Docker Build & Artifact Registry**: Builds the multi-stage container, stamped with the full `github.sha` as `VITE_GIT_COMMIT` (a pushed commit, so the version badge's source link always resolves), directly on GitHub Actions runners with Docker Buildx and GitHub Actions layer caching (`type=gha`), pushing directly to GCP Artifact Registry without consuming Google Cloud Build minutes or Cloud Storage staging quotas.
5. **Map Pack Sync**: Whenever `VITE_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are configured, runs [`scripts/seed_maps.py`](../../scripts/seed_maps.py) to idempotently upsert repo-bundled Map Packs (`maps/europe_1901`) and art assets into `public.map_packs` and the `map-assets` bucket before deploying the revision (and likewise in [`scripts/deploy.ps1`](../../scripts/deploy.ps1) / [`scripts/deploy.sh`](../../scripts/deploy.sh)).
6. **Cloud Run Deployment**: Deploys a new revision to Google Cloud Run with `--no-default-url`, `--update-env-vars`, `--cpu-throttling`, and `--cpu-boost`.
7. **Monitoring Sync**: Runs [`scripts/sync_gcp_monitoring.py`](../../scripts/sync_gcp_monitoring.py) to idempotently create/update the 5 Cloud Logging log-based metrics and 3 Cloud Monitoring dashboards, posting direct Console links into the GitHub Actions job summary.
8. **Summary**: Posts the verified public live URL to the GitHub Actions job summary.
   - **Production Endpoint**: [https://traitoro.us](https://traitoro.us)

### One-Time CI/CD Setup:
Run the setup helper script to create the dedicated service account and export credentials:
```powershell
.\scripts\setup-ci-cd.ps1
```
*(Or on Linux/macOS: `./scripts/setup-ci-cd.sh`)*

Add the following **Repository Secrets** under **Settings > Secrets and variables > Actions**:
- `GCP_PROJECT_ID`: Your GCP project ID.
- `GCP_SA_KEY`: The JSON key generated by `setup-ci-cd` (automatically copied to clipboard).
- `VITE_SUPABASE_URL`: *(Optional)* Supabase project URL.
- `VITE_SUPABASE_ANON_KEY`: *(Optional)* Supabase anon public key.
- `SUPABASE_SERVICE_ROLE_KEY`: *(Optional)* Supabase service role key. Without it game persistence stays off.
- `DATABASE_URL` or `SUPABASE_DB_URL`: *(Optional)* Postgres connection string for running migrations. Use the IPv4 Connection Pooler URI (`aws-0-<region>.pooler.supabase.com:6543`), because GitHub Actions runners have no IPv6.
- `SUPABASE_JWT_SECRET`: *(Optional)* Supabase JWT secret for cryptographic admin token authorization.
- `INTERNAL_TICK_SECRET`: *(Optional)* Bearer token that `POST /api/internal/tick-deadlines` accepts. Store the same value in Supabase Vault as `internal_tick_secret` so the `pg_cron` job can resolve overdue turn clocks while no browser is connected (see [Runtime & Infrastructure](../architecture/runtime-and-infrastructure.md)). Without it the endpoint answers `503` and deadlines resolve only when someone opens the game.
- `GCP_REGION`: *(Optional, defaults to `us-central1`)*

Add the following optional **Repository Variables** under **Settings > Secrets and variables > Actions > Variables**:
- `ENABLE_MAP_STUDIO`: Set to `true` or `false` to control the Map & Nation Creator Studio across CI deployments. Leave unset to preserve whatever value is configured directly on the Cloud Run service (`--update-env-vars` omits empty variables).

---

## 6. Single-Container Multi-Stage Dockerfile

The root [`Dockerfile`](../../Dockerfile) uses a multi-stage build:
1. **Stage 1 (Frontend Builder)**: Node.js 22 builds the React 19 application via `npm run build`, baking in Supabase environment arguments (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`). The build also writes the npm packages' licence notices to `dist/third-party-notices/frontend.txt`.
2. **Stage 2 (FastAPI Runner)**: Python 3.11-slim installs the runtime dependencies from `uv.lock` with `uv sync --locked --no-dev` (no test tools), copies the backend packages (`main.py`, `api/`, `engine/`, `storage/`, `security/`, etc.), mounts the compiled React bundle into `./static`, writes the installed Python packages' licence notices to `static/third-party-notices/backend.txt` (`scripts/check_licenses.py notices`), and launches Uvicorn on `${PORT}`. See [Dependency Licence Check & Third-Party Notices](development.md#dependency-licence-check--third-party-notices).

The test suite (`backend/tests/`) is left out of the image by [`.dockerignore`](../../.dockerignore).

---

## 7. Runtime Feature Flags (Instant Toggles Without Rebuild)

Experimental capabilities can be dark-launched behind runtime environment variables evaluated by [`backend/features.py`](../../backend/features.py) and exposed to the frontend via `GET /api/features` (`Cache-Control: no-store`). Because flags are read at runtime rather than baked into the Vite bundle (`VITE_*`), toggling a flag on Cloud Run requires no Docker image rebuild.

- **`ENABLE_MAP_STUDIO`** *(default `false` in production; `true` in local dev launchers)*: Gates `/studio`, `/studio/:mapId`, Studio UI entry points, the Host Game **Map Theater** selector, and all `/api/studio/maps/*` routes (`404 Not Found` when disabled). Public `/api/maps/*` endpoints remain active for existing games. On Cloud Run, Studio's art uploads stay off unless `backend/copyright_agent.json` names a registered DMCA agent (see [Art uploads and the DMCA agent](../features/terms-of-service.md#art-uploads-and-the-dmca-agent)).
- **Instant Cloud Run toggle**:
  ```bash
  gcloud run services update traitorous --region us-central1 --update-env-vars ENABLE_MAP_STUDIO=true
  ```
- **Terraform (`terraform/terraform.tfvars`)**: Set `enable_map_studio = true` (or `false`) before `terraform apply` (note that Terraform owns the full Cloud Run `env` list and resets console overrides).
- **Deploy scripts**: Pass `-EnableMapStudio "true"` to [`scripts/deploy.ps1`](../../scripts/deploy.ps1), set `ENABLE_MAP_STUDIO=true` before [`scripts/deploy.sh`](../../scripts/deploy.sh), or add `ENABLE_MAP_STUDIO=true` to `frontend/.env` (when omitted, `--update-env-vars` leaves the live Cloud Run value untouched).

See [Runtime Feature Flags Architecture & Runbook](../architecture/feature-flags.md) for the full design, boolean parsing rules, and contributor guide.

---

## 8. Cloud Monitoring Dashboards & Endpoint Observability

Because Cloud Run's built-in `run.googleapis.com/request_latencies` metric aggregates across the entire service and mixes `/api/*` calls with static assets and long-lived WebSocket connections, [`backend/telemetry.py`](../../backend/telemetry.py) emits single-line structured JSON logs to `stdout` when running in Cloud Run (`K_SERVICE` set, or `ENABLE_GCP_TELEMETRY=1`).

### Structured Telemetry Events (`jsonPayload.event_type`)
1. **`api_request`** (`TelemetryMiddleware` on `/api/*` routes): Records `route_key` (e.g. `POST /api/games/{game_id}/join`), parameterized `endpoint`, `method`, `status_code`, `status_class` (`2xx`/`4xx`/`5xx`), and `latency_ms`. Unmatched `/api/*` paths collapse to `/api/_unmatched` to avoid label cardinality explosion.
2. **`engine_adjudicate`** (`adjudicate_turn` in [`backend/engine/adjudicator/resolver.py`](../../backend/engine/adjudicator/resolver.py)): Records `phase` (`Movement`, `Retreats`, `Adjustments`), `unit_count`, `order_count`, and `latency_ms`.
3. **`supabase_query`** (every Supabase call in [`backend/storage/`](../../backend/storage/), through `record_supabase_query`): Records `operation` (one fixed name per storage call, for example `load_game`, `save_game`, `load_summaries`, `delete_game`, `load_phase`, `load_press`, `save_press`, `upsert_profile`, `search_games`, `global_game_stats`), `outcome` (`ok`, `not_found`, `error`), `status_code`, and `latency_ms`.

### Provisioned Log-Based Metrics & Dashboards
Both the automated CI/CD deploy job (`.github/workflows/ci.yml`), manual deploy scripts (`scripts/deploy.*` via [`scripts/sync_gcp_monitoring.py`](../../scripts/sync_gcp_monitoring.py)), and `terraform apply` keep these resources in sync automatically:
- **5 Log-Based Metrics (`terraform/monitoring.tf` & `scripts/sync_gcp_monitoring.py`)**:
  - `${service_name}_api_request_count` & `${service_name}_api_request_latency_ms`
  - `${service_name}_engine_adjudicate_latency_ms`
  - `${service_name}_supabase_query_count` & `${service_name}_supabase_query_latency_ms`
- **3 Cloud Monitoring Dashboards (`terraform/dashboards.tf` & `scripts/sync_gcp_monitoring.py`)**:
  1. **Sloplomacy — API Endpoint Performance**: p50/p95/p99 latency, RPS, and 4xx/5xx error rates broken down by `route_key` and HTTP method.
  2. **Sloplomacy — Cloud Run Infrastructure & Scale-to-Zero**: Active/idle instance counts, cold-start startup latency, CPU/memory utilization, max request concurrency (HTTP + WebSockets), billable instance time, and network egress/ingress.
  3. **Sloplomacy — Game Engine & Supabase Persistence**: DATC adjudication latency and throughput by phase, plus Supabase query latency, throughput, and error rates by operation.

See the [Observability, Cloud Monitoring Dashboards & Telemetry Maintenance Guide](observability-and-dashboards.md) for live Console URLs, full event schemas, performance baselines, `gcloud logging read` triage recipes, and telemetry invariants.

---

## 9. Search Engines

The site is `https://traitoro.us`. What crawlers read is static and ships with the build from `frontend/public/`, which the SPA route in `backend/main.py` serves before falling back to `index.html`:

- `robots.txt` allows everything except per-player pages (`/game/`, `/new`) and names the sitemap. It never names a page behind a feature flag (the Map Studio, `ENABLE_MAP_STUDIO`): the file is public, so listing one would advertise it. Without the flag, `/studio` shows nothing of the Studio. It must leave `/api/` open: Google renders the app, and the page draws nothing without its API calls.
- `sitemap.xml` lists the public pages (`/`, `/stats`, `/privacy`, `/terms`). A new public page goes in it; `src/utils/crawlerFiles.test.ts` checks each entry is a real route that `robots.txt` allows.
- `index.html` carries the description, link-preview tags with full image URLs, and a `<noscript>` intro with the non-affiliation line. It has no canonical link, because every path serves the same file and a fixed canonical would fold the other pages into `/`.

Register the domain in [Google Search Console](https://search.google.com/search-console) (Cloud Run domain mapping needs it verified with Google anyway) and submit `https://traitoro.us/sitemap.xml` under Sitemaps. After a deploy that adds pages, resubmit it; use URL Inspection to request indexing of a single page.
