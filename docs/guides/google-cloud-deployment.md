# Google Cloud Serverless Deployment Blueprint (Cloud Run + Supabase)

This guide outlines how to deploy the **Traitorous** using **Google Cloud Platform (GCP)** with a true **scale-to-zero serverless architecture**, paired with **Supabase** for Authentication, cryptographically authorized host controls, and persistent PostgreSQL state tracking.

## Contents

- [1. Architectural Highlights & Zero-Cost Tier](#1-architectural-highlights--zero-cost-tier)
- [2. Setting Up Supabase & Database Migrations](#2-setting-up-supabase--database-migrations)
- [3. Infrastructure as Code (Terraform)](#3-infrastructure-as-code-terraform)
- [4. Automated CI/CD Deployment (GitHub Actions)](#4-automated-cicd-deployment-github-actions)
- [5. Single-Container Multi-Stage Dockerfile](#5-single-container-multi-stage-dockerfile)
- [6. Runtime Feature Flags (Instant Toggles Without Rebuild)](#6-runtime-feature-flags-instant-toggles-without-rebuild)
- [7. Cloud Monitoring Dashboards & Endpoint Observability](#7-cloud-monitoring-dashboards--endpoint-observability)
- [8. Turn Emails (Amazon SES)](#8-turn-emails-amazon-ses)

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
| **Compute Runtime** | **Google Cloud Run** | **Scale-to-zero ($0 idle cost)**. Uses Google Cloud Run's free tier (2M requests/month, 360,000 vCPU-seconds, 360,000 GiB-seconds). Configured with `--min-instances 0`, `--max-instances 1` (games live in one process), `--concurrency 1000` (shared by open WebSockets and HTTP requests), `--cpu-throttling` (CPU charged only during active request processing), and `--cpu-boost` (startup CPU boost to slash cold-start delays). Includes client-side background idle disconnection to prevent abandoned browser tabs from keeping instances awake. |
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
5. (Optional) **Auth Email Templates**: Version-controlled HTML templates live in [`supabase/templates/`](../../supabase/templates/) (`confirmation.html`, `magic_link.html`, `recovery.html`, `email_change.html`, also wired into [`supabase/config.toml`](../../supabase/config.toml) for local `--full` runs). To sync them automatically on deploy (or once from your machine):
   - In the Supabase Dashboard, open **Account → Access Tokens** and generate a Personal Access Token.
   - Add it as the `SUPABASE_ACCESS_TOKEN` GitHub Actions repository secret (alongside `VITE_SUPABASE_URL` or `SUPABASE_PROJECT_REF`), or run locally:
     ```bash
     # Preview keys without modifying Supabase:
     uv run python scripts/sync_supabase_email_templates.py --dry-run
     # Apply to your hosted project:
     SUPABASE_ACCESS_TOKEN=sbp_... SUPABASE_URL=https://<project-ref>.supabase.co \
       uv run python scripts/sync_supabase_email_templates.py
     ```
   - The script sends a partial `PATCH /v1/projects/{ref}/config/auth` updating **only** `mailer_subjects_*` and `mailer_templates_*_content` for those four templates—it never touches OAuth secrets, Passkeys, redirect URLs, or custom SMTP settings.
   - *(Note on sender name & footer)*: The `From` name and the removal of Supabase's *"powered by Supabase"* footer come from custom SMTP, which [Auth Emails Through Amazon SES SMTP](#auth-emails-through-amazon-ses-smtp) sets up.

---

### Game Persistence Needs the Service Role Key
The backend saves games only with `SUPABASE_SERVICE_ROLE_KEY` (or `SUPABASE_KEY` holding the service role key). It never falls back to the anon key: RLS gives the anon key zero rows, so the lobby sync would take every saved game for deleted. With no service role key, or with a key that is the anon key, persistence stays off and the server logs an error once at the first database call. Games then live in memory only and are lost when the instance stops.

---

## 3. Infrastructure as Code (Terraform)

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
  - The image defaults to `${var.region}-docker.pkg.dev/${var.project_id}/${var.artifact_repository_id}/${var.service_name}:latest`, matching the CI workflow. Set `container_image` if deploying a custom tag.
  - Terraform owns the service's whole environment list: a variable set by hand in the console is removed on the next `terraform apply`. `PORT` is not set, because Cloud Run reserves it. `FRONTEND_ORIGIN` (`var.frontend_origin`) is the one origin CORS allows when hosted (`runtime_mode.is_hosted()`, i.e. on Cloud Run or under `ENVIRONMENT=production`); leave it empty when the frontend is served from the same container. `SUPABASE_KEY` is the service role key only.
- [`terraform/monitoring.tf`](../../terraform/monitoring.tf): Provisions 5 Google Cloud Log-Based Metrics (`google_logging_metric`) extracting structured JSON fields emitted by [`backend/telemetry.py`](../../backend/telemetry.py).
- [`terraform/dashboards.tf`](../../terraform/dashboards.tf): Provisions 3 Google Cloud Monitoring Dashboards (`google_monitoring_dashboard`) for API Endpoint Performance, Cloud Run Infrastructure & Scale-to-Zero Health, and Game Engine & Supabase Persistence.
- [`terraform/variables.tf`](../../terraform/variables.tf): Configurable parameters (`project_id`, `region`, `service_name`, container image, Supabase URL, anon key, service role key, JWT secret, `enable_map_studio` and `enable_aero_theme`, both defaulting to `false`).
- [`terraform/outputs.tf`](../../terraform/outputs.tf): Emits the live Cloud Run service URL, Artifact Registry endpoint, and provisioned Cloud Monitoring Dashboard resource IDs.

---

## 4. Automated CI/CD Deployment (GitHub Actions)

The repository features an automated GitHub Actions pipeline in [`.github/workflows/ci.yml`](../../.github/workflows/ci.yml) that triggers on every push/merge to `main` (or `master`) and supports manual triggering via `workflow_dispatch`. Only runs on `main` deploy.

```mermaid
flowchart TD
    Ev["push / pull_request to main<br/>or workflow_dispatch"] --> Q["Code Quality & Linting<br/>Ruff · Biome · tsc"]
    Ev --> BT["Backend Tests (Pytest)<br/>go test · pytest"]
    Ev --> FT["Frontend Tests & Build Check<br/>Vitest · npm run build"]
    Ev --> MT["Supabase Migration Tests<br/>apply twice · RLS checks · live PostgREST tests"]
    Q & BT & FT & MT --> Gate{"push or workflow_dispatch<br/>on main?"}
    Gate -->|no| Stop["done"]
    Gate -->|yes| Mig["Apply migrations<br/>(if DATABASE_URL)"]
    Mig --> Img["Buildx → Artifact Registry<br/>(gha layer cache)"]
    Img --> Maps["seed_maps.py<br/>(if Supabase keys)"]
    Maps --> Smtp["configure_supabase_auth_smtp.py<br/>(if SUPABASE_ACCESS_TOKEN + SES_SMTP_USER/PASS)"]
    Smtp --> Tpl["sync_supabase_email_templates.py<br/>(if SUPABASE_ACCESS_TOKEN)"]
    Tpl --> Dep["gcloud run deploy<br/>--max-instances 1 --update-env-vars"]
    Dep --> Mon["sync_gcp_monitoring.py<br/>metrics + dashboards"]
    Mon --> Sum["Job summary with live URL"]
```

### Pipeline Execution Flow:
1. **Quality Gates**: The quality-gate jobs run on every push and pull request: Code Quality & Linting (Ruff, Biome, `tsc`), Backend Tests (the Go tests of `godip-bridge`, then `pytest`, Python 3.13), Frontend Tests & Build Check (`vitest`, `npm run build`, Node.js 24), and Supabase Migration Tests (every migration applied twice to a scratch Postgres to prove it is idempotent, trigger and RLS checks, then live FastAPI ↔ PostgREST ↔ Postgres tests). Each job has a `timeout-minutes` limit, so a hung test fails the run instead of holding it for six hours. The E2E Tests (Playwright) job (`scripts/e2e_runner.py run --all` on bundled Chromium) is switched off with `if: false` until the scenarios are stable on CI runners, so it is not a gate for now.
2. **Conditional Deployment**: The deploy job needs every quality gate and runs only for `main`, on a push or a manual `workflow_dispatch`, never for a pull request or another branch. The job uses the `production` GitHub environment. A newer merge never cancels a run on `main`: it waits for the one in progress, and if several merges pile up, GitHub keeps only the newest waiting run. Only pull request runs cancel their predecessors.
3. **Migrations**: When `DATABASE_URL` (or `SUPABASE_DB_URL`) is set, runs every migration with `psql -v ON_ERROR_STOP=1 --single-transaction`. A failing migration rolls back the whole run and stops the deploy. Without the secret the step is skipped.
4. **Direct Docker Build & Artifact Registry**: Builds the multi-stage container, stamped with the full `github.sha` as `VITE_GIT_COMMIT` (a pushed commit, so the version badge's source link always resolves), directly on GitHub Actions runners with Docker Buildx and GitHub Actions layer caching (`type=gha`), pushing directly to GCP Artifact Registry without consuming Google Cloud Build minutes or Cloud Storage staging quotas.
5. **Map Pack & Email Template Sync**: Whenever `VITE_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are configured, runs [`scripts/seed_maps.py`](../../scripts/seed_maps.py) to idempotently upsert repo-bundled Map Packs (`maps/europe_1901`) and art assets into `public.map_packs` and the `map-assets` bucket before deploying the revision. When `SUPABASE_ACCESS_TOKEN`, `SES_SMTP_USER`, and `SES_SMTP_PASS` are set, it first runs [`scripts/configure_supabase_auth_smtp.py`](../../scripts/configure_supabase_auth_smtp.py) to point Supabase Auth's emails at Amazon SES SMTP (see [Auth Emails Through Amazon SES SMTP](#auth-emails-through-amazon-ses-smtp)). Then, when `SUPABASE_ACCESS_TOKEN` is set, it runs [`scripts/sync_supabase_email_templates.py`](../../scripts/sync_supabase_email_templates.py) to push the four Auth email templates from `supabase/templates/`. SMTP goes first because hosted Supabase refuses custom templates while the project still uses the built-in mailer, so `SUPABASE_ACCESS_TOKEN` without `SES_SMTP_USER`/`SES_SMTP_PASS` fails the template step.
6. **Cloud Run Deployment**: Deploys a new revision to Google Cloud Run with `--no-default-url`, `--update-env-vars`, `--cpu-throttling`, and `--cpu-boost`.
7. **Monitoring Sync**: Runs [`scripts/sync_gcp_monitoring.py`](../../scripts/sync_gcp_monitoring.py) to idempotently create/update the 5 Cloud Logging log-based metrics and 3 Cloud Monitoring dashboards, posting direct Console links into the GitHub Actions job summary.
8. **Summary**: Posts the verified public live URL to the GitHub Actions job summary.
   - **Production Endpoint**: [https://traitoro.us](https://traitoro.us)

### CI/CD Secrets & Variables:
Add the following **Repository Secrets** under **Settings > Secrets and variables > Actions**:
- `GCP_PROJECT_ID`: Your GCP project ID.
- `GCP_SA_KEY`: The JSON key for a GCP service account with Cloud Run, Artifact Registry, Logging, and Monitoring permissions.
- `VITE_SUPABASE_URL`: *(Optional)* Supabase project URL.
- `VITE_SUPABASE_ANON_KEY`: *(Optional)* Supabase anon public key.
- `SUPABASE_SERVICE_ROLE_KEY`: *(Optional)* Supabase service role key. Without it game persistence stays off.
- `SUPABASE_ACCESS_TOKEN`: *(Optional)* Supabase access token used by `scripts/configure_supabase_auth_smtp.py` and `scripts/sync_supabase_email_templates.py` on deploy. A token scoped to the one project with **Project admin** and **Auth config** set to Read and write, everything else No access, works. Set it together with `SES_SMTP_USER` and `SES_SMTP_PASS`, because the template sync fails while Auth still uses the built-in mailer.
- `SUPABASE_PROJECT_REF`: *(Optional)* Explicit 20-character Supabase project ref if `VITE_SUPABASE_URL` is a custom domain rather than `https://<ref>.supabase.co`.
- `DATABASE_URL` or `SUPABASE_DB_URL`: *(Optional)* Postgres connection string for running migrations. Use the IPv4 Connection Pooler URI (`aws-0-<region>.pooler.supabase.com:6543`), because GitHub Actions runners have no IPv6.
- `SUPABASE_JWT_SECRET`: *(Optional)* Supabase JWT secret for cryptographic admin token authorization.
- `INTERNAL_TICK_SECRET`: *(Optional)* Bearer token that `POST /api/internal/tick-deadlines` accepts. When `DATABASE_URL` (or `SUPABASE_DB_URL`) is also set, CI (`scripts/sync_supabase_tick_secret.py`) automatically syncs this value into Supabase Vault as `internal_tick_secret` (along with `tick_endpoint_url` when `PUBLIC_APP_URL` is set) so the `pg_cron` job stays in lockstep with Cloud Run (see [Runtime & Infrastructure](../architecture/runtime-and-infrastructure.md)). Without it the endpoint answers `503` and deadlines resolve only when someone opens the game.
- `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` / `AWS_SES_REGION`: *(Optional)* AWS IAM credentials and region for Amazon SES turn emails (`traitorous-ses-api`). Turn emails stay off without them (see [8. Turn Emails](#8-turn-emails-amazon-ses)).
- `SES_SMTP_USER` / `SES_SMTP_PASS`: *(Optional)* Amazon SES SMTP credentials (`traitorous-ses-smtp`) that Supabase Auth uses. Without them Auth keeps Supabase's built-in, rate-limited mailer (see [Auth Emails Through Amazon SES SMTP](#auth-emails-through-amazon-ses-smtp)).
- `GCP_REGION`: *(Optional, defaults to `us-central1`)*

Add the following optional **Repository Variables** under **Settings > Secrets and variables > Actions > Variables**:
- `PUBLIC_APP_URL`: The site's public URL (e.g. `https://traitoro.us`), used for the links in turn emails. Turn emails stay off without it.
- `TURN_EMAIL_FROM`: *(Optional)* Sender of turn emails; unset means `Traitorous <turns@mail.traitoro.us>`.
- `AUTH_EMAIL_SENDER`: *(Optional)* From address of Supabase Auth emails; unset means `noreply@mail.traitoro.us` (sender name `Traitorous`).
- `AUTH_EMAILS_PER_HOUR`: *(Optional)* Project-wide limit on Supabase Auth emails per hour; unset means 150.
- `ENABLE_MAP_STUDIO`: Set to `true` or `false` to control the Map & Nation Creator Studio across CI deployments. Leave unset to preserve whatever value is configured directly on the Cloud Run service (`--update-env-vars` omits empty variables).
- `ENABLE_AERO_THEME`: The same, for the Frutiger Aero theme.

---

## 5. Single-Container Multi-Stage Dockerfile

The root [`Dockerfile`](../../Dockerfile) uses a multi-stage build:
1. **Stage 1 (Frontend Builder)**: Node.js 24 builds the React 19 application via `npm run build`, baking in Supabase environment arguments (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`). The build also writes the npm packages' license notices to `dist/third-party-notices/frontend.txt`.
2. **Stage 2 (Rules Engine Builder)**: Go 1.27 builds [`godip-bridge`](../backend/adjudicator.md#2-the-godip-bridge-program) as a static binary (`CGO_ENABLED=0`) and writes the license notices of the Go code in it.
3. **Stage 3 (FastAPI Runner)**: Python 3.13-slim installs the runtime dependencies from `uv.lock` with `uv sync --locked --no-dev` (no test tools), copies `godip-bridge` to `/usr/local/bin` (`GODIP_BRIDGE_BIN`), copies the backend packages (`main.py`, `api/`, `engine/`, `storage/`, `security/`, etc.), mounts the compiled React bundle into `./static`, writes the installed Python packages' license notices to `static/third-party-notices/backend.txt` (`scripts/check_licenses.py notices`) next to `godip-bridge.txt`, and launches Uvicorn on `${PORT}`. The build asks the rules engine to check the default map, so an image whose rules engine does not run never gets deployed. See [Dependency License Check & Third-Party Notices](development.md#dependency-license-check--third-party-notices).

The test suite (`backend/tests/`) is left out of the image by [`.dockerignore`](../../.dockerignore).

---

## 6. Runtime Feature Flags (Instant Toggles Without Rebuild)

Experimental capabilities can be dark-launched behind runtime environment variables evaluated by [`backend/features.py`](../../backend/features.py) and exposed to the frontend via `GET /api/features` (`Cache-Control: no-store`). Because flags are read at runtime rather than baked into the Vite bundle (`VITE_*`), toggling a flag on Cloud Run requires no Docker image rebuild.

- **`ENABLE_MAP_STUDIO`** *(default `false` in production; `true` in local dev launchers)*: Gates `/studio`, `/studio/:mapId`, Studio UI entry points, the Host Game **Map Theater** selector, and all `/api/studio/maps/*` routes (`404 Not Found` when disabled). Public `/api/maps/*` endpoints remain active for existing games.
- **`ENABLE_AERO_THEME`** *(default `false` in production; `true` in local dev launchers)*: Offers the Frutiger Aero theme in Display Settings. While it is off, players who had picked it see 1901.
- **Instant Cloud Run toggle**:
  ```bash
  gcloud run services update traitorous --region us-central1 --update-env-vars ENABLE_MAP_STUDIO=true
  ```
- **Terraform (`terraform/terraform.tfvars`)**: Set `enable_map_studio = true` (or `false`) before `terraform apply` (note that Terraform owns the full Cloud Run `env` list and resets console overrides).

See [Runtime Feature Flags Architecture & Runbook](../architecture/feature-flags.md) for the full design, boolean parsing rules, and contributor guide.

---

## 7. Cloud Monitoring Dashboards & Endpoint Observability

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

## 8. Turn Emails (Amazon SES)

Long matches email their players when a turn resolves ([Turn Emails](../features/notifications-and-sound.md#turn-emails)). The backend sends them itself through Amazon SESv2's HTTPS API (`POST https://email.<region>.amazonaws.com/v2/email/outbound-emails`) signed with stdlib AWS SigV4 (no `boto3` dependency), not SMTP, which Cloud Run restricts, and not Supabase Auth's mailer, which is rate limited. Nothing is sent until all of the following are done:

1. **Amazon SES sending domain.** In Amazon SES (`us-east-1`), add the domain identity `mail.traitoro.us` with Easy DKIM (`RSA_2048_BIT`) and custom MAIL FROM `bounce.mail.traitoro.us`. Enable account-level bounce and complaint suppression and request production access (leaving the 200/day sandbox).
2. **DNS at Porkbun.** Add the 3 DKIM `CNAME` records under `._domainkey.mail`, the `MX` record on `bounce.mail` (`feedback-smtp.us-east-1.amazonses.com`, priority `10`), and the `TXT` SPF record on `bounce.mail` (`v=spf1 include:amazonses.com ~all`). Wait until identity, DKIM, and MAIL FROM all report `SUCCESS`.
3. **IAM credentials.** Create a least-privilege IAM user (`traitorous-ses-api`) allowed only `ses:SendEmail` / `ses:SendRawEmail` on `mail.traitoro.us`, and store `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, and `AWS_SES_REGION` as repository secrets.
4. **Site URL.** Set the `PUBLIC_APP_URL` repository variable (or `public_app_url`) to `https://traitoro.us`. Links in the emails, the unsubscribe link included, point there.
5. **Check it.** Deploy, start a long match with a second signed-in account, finalize both powers and confirm one email arrives, passes SPF, DKIM and DMARC (the message's *Authentication-Results* header), and that its unsubscribe link turns the Account Settings switch off. Each send is logged as an `email_batch` telemetry event with its HTTP status only.

### Auth Emails Through Amazon SES SMTP

Supabase Auth's built-in mailer is for testing: it sends only a couple of auth emails an hour for the **whole project**, then refuses the rest with HTTP 429. Separately, one address must wait about 60 s between auth emails; the auth modal shows that 429 as "wait a minute". So magic-link, password-reset, confirmation and email-change emails go through Amazon SES SMTP from the same verified `mail.traitoro.us` domain as turn emails:

1. **A second IAM user.** Create `traitorous-ses-smtp` scoped to `mail.traitoro.us`, derive its SES SMTP password (version `0x04` SigV4 HMAC-SHA256), and store `SES_SMTP_USER` and `SES_SMTP_PASS` as repository secrets. Keeping it apart from `traitorous-ses-api` means either one can be revoked alone.
2. **Deploy.** With `SUPABASE_ACCESS_TOKEN` also set, the deploy job runs, before the template sync (Supabase refuses custom templates until custom SMTP is on), [`scripts/configure_supabase_auth_smtp.py`](../../scripts/configure_supabase_auth_smtp.py). It sends one partial `PATCH /v1/projects/{ref}/config/auth` with only these fields, so the setup is reproducible rather than set by hand in the dashboard:

   | Field | Value |
   | :--- | :--- |
   | `smtp_host` / `smtp_port` | `email-smtp.<region>.amazonaws.com` / `465` |
   | `smtp_user` / `smtp_pass` | `SES_SMTP_USER` / `SES_SMTP_PASS` (read from the environment only, never printed) |
   | `smtp_admin_email` / `smtp_sender_name` | `noreply@mail.traitoro.us` (`AUTH_EMAIL_SENDER`) / `Traitorous` |
   | `rate_limit_email_sent` | **300 auth emails per hour** for the project (`AUTH_EMAILS_PER_HOUR`); Supabase lets you change it only once custom SMTP is on. Raise or lower it to match your SES quota. |
   | `smtp_max_frequency` | 60 s between auth emails to one address |

   To run it once from your machine:
   ```bash
   # Validate and print the settings, password redacted, without calling Supabase:
   SES_SMTP_USER=... SES_SMTP_PASS=... uv run python scripts/configure_supabase_auth_smtp.py --dry-run
   # Apply to the hosted project:
   SES_SMTP_USER=... SES_SMTP_PASS=... SUPABASE_ACCESS_TOKEN=sbp_... SUPABASE_URL=https://<project-ref>.supabase.co \
     uv run python scripts/configure_supabase_auth_smtp.py
   ```
3. **Check it.** Request a magic link, a password reset and a sign-up confirmation on the live site. Each should come from `Traitorous <noreply@mail.traitoro.us>` without the Supabase footer and pass SPF, DKIM and DMARC (the *Authentication-Results* header).

Local Tier 2 (`--full`) is unaffected: `supabase/config.toml` keeps sending every auth email to Mailpit (`[local_smtp]`, port `54324`).
