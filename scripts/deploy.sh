#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." >/dev/null 2>&1 && pwd)"
cd "$REPO_ROOT"

echo "=========================================================="
echo "  Traitorous 1901 - Google Cloud Run Automated Deployer   "
echo "=========================================================="

# --allow-dirty (anywhere in the arguments) is the emergency override for the source check below.
ALLOW_DIRTY=""
POSITIONAL=()
for arg in "$@"; do
  if [ "$arg" = "--allow-dirty" ]; then
    ALLOW_DIRTY="--allow-dirty"
  else
    POSITIONAL+=("$arg")
  fi
done
set -- ${POSITIONAL[@]+"${POSITIONAL[@]}"}

# AGPL-3.0 section 13: the version badge links to this commit on GitHub, so refuse a dirty tree
# or a commit that is not pushed. The stamp printed here becomes the image's VITE_GIT_COMMIT.
PYTHON_BIN="$(command -v python3 || command -v python)"
if ! SHORT_SHA=$("$PYTHON_BIN" "$REPO_ROOT/scripts/check_deploy_tree.py" $ALLOW_DIRTY); then
  exit 1
fi

PROJECT_ID="${1:-$(gcloud config get-value project 2>/dev/null)}"
REGION="${2:-us-central1}"
SERVICE_NAME="${3:-traitorous}"
ARTIFACT_REPO="${4:-diplomacy-repo}"
IMAGE_TAG="${REGION}-docker.pkg.dev/${PROJECT_ID}/${ARTIFACT_REPO}/${SERVICE_NAME}:latest"

if [ -z "$PROJECT_ID" ]; then
  echo "Error: No active GCP project configured. Run 'gcloud config set project <PROJECT_ID>'."
  exit 1
fi

echo "[✓] Target GCP Project: $PROJECT_ID"
echo "[✓] Target GCP Region : $REGION"

SUPABASE_URL=""
SUPABASE_ANON_KEY=""
SUPABASE_SERVICE_ROLE_KEY=""
SUPABASE_JWT_SECRET=""
INTERNAL_TICK_SECRET=""
ENABLE_MAP_STUDIO="${ENABLE_MAP_STUDIO:-}"

if [ -f "frontend/.env" ]; then
  SUPABASE_URL=$(grep -E '^(VITE_)?SUPABASE_URL=' frontend/.env | head -n1 | cut -d '=' -f2- | tr -d ' "' || true)
  SUPABASE_ANON_KEY=$(grep -E '^(VITE_)?SUPABASE_ANON_KEY=' frontend/.env | head -n1 | cut -d '=' -f2- | tr -d ' "' || true)
  SUPABASE_SERVICE_ROLE_KEY=$(grep -E '^SUPABASE_SERVICE_ROLE_KEY=' frontend/.env | head -n1 | cut -d '=' -f2- | tr -d ' "' || true)
  SUPABASE_JWT_SECRET=$(grep -E '^SUPABASE_JWT_SECRET=' frontend/.env | head -n1 | cut -d '=' -f2- | tr -d ' "' || true)
  INTERNAL_TICK_SECRET=$(grep -E '^INTERNAL_TICK_SECRET=' frontend/.env | head -n1 | cut -d '=' -f2- | tr -d ' "' || true)
  if [ -z "$ENABLE_MAP_STUDIO" ]; then
    ENABLE_MAP_STUDIO=$(grep -E '^ENABLE_MAP_STUDIO=' frontend/.env | head -n1 | cut -d '=' -f2- | tr -d ' "' || true)
  fi
fi

# The backend persists games only with the service role key. RLS gives the anon key zero rows,
# so falling back to it would make every saved game look deleted.
if [ -n "$SUPABASE_URL" ] && [ -z "$SUPABASE_SERVICE_ROLE_KEY" ]; then
  echo "[!] Warning: SUPABASE_SERVICE_ROLE_KEY is not in frontend/.env. Game persistence stays off unless the service already has it."
fi

# --update-env-vars keeps variables set by hand on the service, and only values that are present
# are sent, so a missing value never blanks one that is already set.
ENV_VARS=""
add_env() {
  if [ -n "$2" ]; then
    ENV_VARS="${ENV_VARS:+${ENV_VARS},}$1=$2"
  fi
}
add_env VITE_SUPABASE_URL "$SUPABASE_URL"
add_env VITE_SUPABASE_ANON_KEY "$SUPABASE_ANON_KEY"
add_env SUPABASE_URL "$SUPABASE_URL"
add_env SUPABASE_KEY "$SUPABASE_SERVICE_ROLE_KEY"
add_env SUPABASE_SERVICE_ROLE_KEY "$SUPABASE_SERVICE_ROLE_KEY"
add_env SUPABASE_JWT_SECRET "$SUPABASE_JWT_SECRET"
add_env INTERNAL_TICK_SECRET "$INTERNAL_TICK_SECRET"
add_env ENABLE_MAP_STUDIO "$ENABLE_MAP_STUDIO"
ENV_FLAGS=()
if [ -n "$ENV_VARS" ]; then
  ENV_FLAGS=(--update-env-vars "$ENV_VARS")
fi

echo "--> Enabling Google Cloud APIs..."
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com logging.googleapis.com monitoring.googleapis.com --project "$PROJECT_ID"

echo "--> Ensuring Artifact Registry repository '$ARTIFACT_REPO' exists..."
if ! gcloud artifacts repositories describe "$ARTIFACT_REPO" --location="$REGION" --project="$PROJECT_ID" &>/dev/null; then
  echo "Creating Artifact Registry repository '$ARTIFACT_REPO'..."
  gcloud artifacts repositories create "$ARTIFACT_REPO" \
    --repository-format=docker \
    --location="$REGION" \
    --description="Docker repository for Traitorous 1901" \
    --project="$PROJECT_ID"
fi

echo "--> Building container with Google Cloud Build..."
gcloud builds submit --config=cloudbuild.yaml --substitutions="_SUPABASE_URL=${SUPABASE_URL},_SUPABASE_ANON_KEY=${SUPABASE_ANON_KEY},_SHORT_SHA=${SHORT_SHA},_IMAGE_TAG=${IMAGE_TAG},_REGION=${REGION}" --project "$PROJECT_ID" .

echo "--> Syncing built-in Map Packs to Supabase..."
if [ -n "$SUPABASE_URL" ] && [ -n "$SUPABASE_SERVICE_ROLE_KEY" ]; then
  if command -v uv >/dev/null 2>&1; then
    SUPABASE_URL="$SUPABASE_URL" SUPABASE_SERVICE_ROLE_KEY="$SUPABASE_SERVICE_ROLE_KEY" uv run --no-dev python "$REPO_ROOT/scripts/seed_maps.py"
  elif [ -x "$REPO_ROOT/.venv/bin/python" ]; then
    SUPABASE_URL="$SUPABASE_URL" SUPABASE_SERVICE_ROLE_KEY="$SUPABASE_SERVICE_ROLE_KEY" "$REPO_ROOT/.venv/bin/python" "$REPO_ROOT/scripts/seed_maps.py"
  else
    SUPABASE_URL="$SUPABASE_URL" SUPABASE_SERVICE_ROLE_KEY="$SUPABASE_SERVICE_ROLE_KEY" python3 "$REPO_ROOT/scripts/seed_maps.py"
  fi
else
  echo "[!] Notice: Supabase URL or service role key not provided; skipping Map Pack sync."
fi

# --max-instances 1 is required: games live in one process.
# --timeout 3600 lets a WebSocket stay open for an hour instead of 5 minutes.
# --cpu-throttling ensures compute charges apply only during active request processing.
# --cpu-boost temporarily allocates extra CPU during cold-start boot.
echo "--> Deploying to Google Cloud Run (Scale-to-zero with Supabase Persistence)..."
gcloud beta run deploy "$SERVICE_NAME" \
  --image "$IMAGE_TAG" \
  --region "$REGION" \
  --project "$PROJECT_ID" \
  --platform managed \
  --allow-unauthenticated \
  --no-default-url \
  --min-instances 0 \
  --max-instances 1 \
  --cpu 1 \
  --memory 512Mi \
  --cpu-throttling \
  --cpu-boost \
  --port 8080 \
  --timeout 3600 \
  ${ENV_FLAGS[@]+"${ENV_FLAGS[@]}"}

echo "--> Syncing Cloud Logging metrics and Monitoring dashboards..."
python3 "$REPO_ROOT/scripts/sync_gcp_monitoring.py" --project "$PROJECT_ID" --service "$SERVICE_NAME"

echo "=========================================================="
echo "  DEPLOYMENT COMPLETE!"
echo "=========================================================="
echo "Service : $SERVICE_NAME (default *.run.app URL disabled)"
echo "Live App: https://traitoro.us"
