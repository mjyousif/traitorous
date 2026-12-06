<#
.SYNOPSIS
  Automated Infrastructure-as-Code Build & Deploy Script for Google Cloud Run + Supabase.
.DESCRIPTION
  Builds the unified single-container image (React + FastAPI) using Google Cloud Build
  and deploys it to Google Cloud Run with true Scale-to-Zero ($0 idle cost) and persistent
  Supabase PostgreSQL state tracking.
#>

param(
    [string]$ProjectId = "",
    [string]$Region = "us-central1",
    [string]$ServiceName = "traitorous",
    [string]$ArtifactRepo = "diplomacy-repo",
    [string]$SupabaseUrl = "",
    [string]$SupabaseAnonKey = "",
    [string]$SupabaseServiceRoleKey = "",
    [string]$SupabaseJwtSecret = "",
    [string]$InternalTickSecret = "",
    [string]$EnableMapStudio = "",
    # Emergency override: deploy a dirty or unpushed tree anyway, stamped "<sha>-dirty".
    [switch]$AllowDirty
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot

Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host "  Traitorous 1901 - Google Cloud Run Automated Deployer   " -ForegroundColor Cyan
Write-Host "==========================================================" -ForegroundColor Cyan

# 0. AGPL-3.0 section 13: the version badge links to this commit on GitHub, so refuse a dirty
# tree or a commit that is not pushed. The stamp printed here becomes the image's VITE_GIT_COMMIT.
$guardArgs = @((Join-Path $RepoRoot "scripts\check_deploy_tree.py"))
if ($AllowDirty) { $guardArgs += "--allow-dirty" }
# The check writes its messages to stderr. Under "Stop", redirected stderr from a native command
# (deploy.ps1 *> log.txt) would end the script with a NativeCommandError instead of showing them.
$prevPreference = $ErrorActionPreference
$ErrorActionPreference = "Continue"
try {
    $ShortSha = (& python @guardArgs)
} finally {
    $ErrorActionPreference = $prevPreference
}
if ($LASTEXITCODE -ne 0 -or -not $ShortSha) {
    Write-Host "[!] Deployment halted by the source check above." -ForegroundColor Red
    exit 1
}
$ShortSha = "$ShortSha".Trim()

# 1. Resolve GCP Project
$detectedProject = (gcloud config get-value project 2>$null).Trim()
if (-not $ProjectId) {
    if ($detectedProject) {
        $confirm = Read-Host "Detected GCP project '$detectedProject'. Use this project? (Y/n or enter new Project ID)"
        if ($confirm -eq "" -or $confirm -match "^[Yy]") {
            $ProjectId = $detectedProject
        } else {
            $ProjectId = $confirm.Trim()
        }
    }
}

if (-not $ProjectId) {
    $ProjectId = Read-Host "Enter your Google Cloud Project ID"
}

if (-not $ProjectId) {
    Write-Host "[!] Error: No GCP Project ID provided." -ForegroundColor Red
    exit 1
}

Write-Host "[OK] Target GCP Project: $ProjectId" -ForegroundColor Green
Write-Host "[OK] Target GCP Region : $Region" -ForegroundColor Green

# 2. Resolve Supabase Environment Variables
$EnvFilePath = Join-Path $RepoRoot "frontend\.env"
if (Test-Path $EnvFilePath) {
    Write-Host "[OK] Reading Supabase credentials from $EnvFilePath..." -ForegroundColor Green
    Get-Content $EnvFilePath | ForEach-Object {
        $line = $_.Trim()
        if ($line -match "^VITE_SUPABASE_URL\s*=\s*(.*)$" -or $line -match "^SUPABASE_URL\s*=\s*(.*)$") {
            if (-not $SupabaseUrl) {
                $SupabaseUrl = $matches[1].Trim('"'' ')
            }
        }
        if ($line -match "^VITE_SUPABASE_ANON_KEY\s*=\s*(.*)$" -or $line -match "^SUPABASE_ANON_KEY\s*=\s*(.*)$") {
            if (-not $SupabaseAnonKey) {
                $SupabaseAnonKey = $matches[1].Trim('"'' ')
            }
        }
        if ($line -match "^SUPABASE_SERVICE_ROLE_KEY\s*=\s*(.*)$" -or $line -match "^SUPABASE_KEY\s*=\s*(.*)$") {
            if (-not $SupabaseServiceRoleKey) {
                $SupabaseServiceRoleKey = $matches[1].Trim('"'' ')
            }
        }
        if ($line -match "^SUPABASE_JWT_SECRET\s*=\s*(.*)$") {
            if (-not $SupabaseJwtSecret) {
                $SupabaseJwtSecret = $matches[1].Trim('"'' ')
            }
        }
        if ($line -match "^INTERNAL_TICK_SECRET\s*=\s*(.*)$") {
            if (-not $InternalTickSecret) {
                $InternalTickSecret = $matches[1].Trim('"'' ')
            }
        }
        if ($line -match "^ENABLE_MAP_STUDIO\s*=\s*(.*)$") {
            if (-not $EnableMapStudio) {
                $EnableMapStudio = $matches[1].Trim('"'' ')
            }
        }
    }
}

if (-not $SupabaseUrl -or -not $SupabaseAnonKey) {
    Write-Host "[!] Notice: Supabase credentials not found in frontend\.env" -ForegroundColor Yellow
    if (-not $SupabaseUrl) {
        $SupabaseUrl = Read-Host "Enter VITE_SUPABASE_URL (press Enter to skip/disable Cloud Auth)"
    }
    if (-not $SupabaseAnonKey -and $SupabaseUrl) {
        $SupabaseAnonKey = Read-Host "Enter VITE_SUPABASE_ANON_KEY"
    }
}

# 3. Enable Required Google Cloud Services
Write-Host ""
Write-Host "--> Enabling required Google Cloud APIs..." -ForegroundColor Cyan
gcloud services enable `
    run.googleapis.com `
    cloudbuild.googleapis.com `
    artifactregistry.googleapis.com `
    logging.googleapis.com `
    monitoring.googleapis.com `
    --project $ProjectId

# 4. Build Container Image with Google Cloud Build (Artifact Registry)
$ImageTag = "$Region-docker.pkg.dev/$ProjectId/${ArtifactRepo}/${ServiceName}:latest"

Write-Host ""
Write-Host "--> Ensuring Artifact Registry repository '$ArtifactRepo' exists..." -ForegroundColor Cyan
& gcloud artifacts repositories describe $ArtifactRepo --location=$Region --project=$ProjectId 2>$null | Out-Null
if ($LASTEXITCODE -ne 0) {
    Write-Host "Creating Artifact Registry repository '$ArtifactRepo'..." -ForegroundColor Yellow
    & gcloud artifacts repositories create $ArtifactRepo `
        --repository-format=docker `
        --location=$Region `
        --description="Docker repository for Traitorous 1901" `
        --project=$ProjectId
}

Write-Host ""
Write-Host "--> Building container on Cloud Build ($ImageTag)..." -ForegroundColor Cyan

$buildSuccess = $false
try {
    gcloud builds submit `
        --config="$RepoRoot\cloudbuild.yaml" `
        --substitutions="_SUPABASE_URL=$SupabaseUrl,_SUPABASE_ANON_KEY=$SupabaseAnonKey,_SHORT_SHA=$ShortSha,_IMAGE_TAG=$ImageTag,_REGION=$Region" `
        --project $ProjectId `
        $RepoRoot
    $buildSuccess = ($LASTEXITCODE -eq 0)
} catch {
    Write-Host "[!] Build failed: $_" -ForegroundColor Red
    exit 1
}

if (-not $buildSuccess) {
    Write-Host "[!] Cloud Build encountered an error. Halting deployment." -ForegroundColor Red
    exit 1
}

# 5. Sync Built-In Map Packs (`maps/<map_id>/`) to Supabase
Write-Host ""
if ($SupabaseUrl -and $SupabaseServiceRoleKey) {
    Write-Host "--> Syncing built-in Map Packs to Supabase..." -ForegroundColor Cyan
    $prevSupaUrl = $env:SUPABASE_URL
    $prevSupaKey = $env:SUPABASE_SERVICE_ROLE_KEY
    try {
        $env:SUPABASE_URL = $SupabaseUrl
        $env:SUPABASE_SERVICE_ROLE_KEY = $SupabaseServiceRoleKey
        $seedScript = Join-Path $RepoRoot "scripts\seed_maps.py"
        $venvPython = Join-Path $RepoRoot ".venv\Scripts\python.exe"
        if (Get-Command uv -ErrorAction SilentlyContinue) {
            & uv run --no-dev python $seedScript
        } elseif (Test-Path $venvPython) {
            & $venvPython $seedScript
        } else {
            & python $seedScript
        }
        if ($LASTEXITCODE -ne 0) {
            Write-Host "[!] Map Pack sync failed with exit code $LASTEXITCODE." -ForegroundColor Red
            exit 1
        }
    } finally {
        $env:SUPABASE_URL = $prevSupaUrl
        $env:SUPABASE_SERVICE_ROLE_KEY = $prevSupaKey
    }
} else {
    Write-Host "[!] Skipping Map Pack sync (SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY not set)." -ForegroundColor Yellow
}

# 6. Deploy to Google Cloud Run (Scale-to-zero)
Write-Host ""
Write-Host "--> Deploying service to Google Cloud Run with Supabase Database Persistence..." -ForegroundColor Cyan

# The backend persists games only with the service role key. RLS gives the anon key zero rows,
# so falling back to it would make every saved game look deleted.
if ($SupabaseUrl -and -not $SupabaseServiceRoleKey) {
    Write-Host "[!] Warning: no SUPABASE_SERVICE_ROLE_KEY given. Game persistence stays off unless the service already has it." -ForegroundColor Yellow
}

# --update-env-vars keeps variables set by hand on the service, and only values that are present
# are sent, so a missing value never blanks one that is already set.
$envPairs = [ordered]@{
    VITE_SUPABASE_URL         = $SupabaseUrl
    VITE_SUPABASE_ANON_KEY    = $SupabaseAnonKey
    SUPABASE_URL              = $SupabaseUrl
    SUPABASE_KEY              = $SupabaseServiceRoleKey
    SUPABASE_SERVICE_ROLE_KEY = $SupabaseServiceRoleKey
    SUPABASE_JWT_SECRET       = $SupabaseJwtSecret
    INTERNAL_TICK_SECRET      = $InternalTickSecret
    ENABLE_MAP_STUDIO         = $EnableMapStudio
}
$envVars = ($envPairs.GetEnumerator() | Where-Object { $_.Value } | ForEach-Object { "$($_.Key)=$($_.Value)" }) -join ","

# --max-instances 1 is required: games live in one process.
# --timeout 3600 lets a WebSocket stay open for an hour instead of 5 minutes.
# --cpu-throttling ensures compute charges apply only during active request processing.
# --cpu-boost temporarily allocates extra CPU during cold-start boot.
$deployArgs = @(
    "beta", "run", "deploy", $ServiceName,
    "--image", $ImageTag,
    "--region", $Region,
    "--project", $ProjectId,
    "--platform", "managed",
    "--allow-unauthenticated",
    "--no-default-url",
    "--min-instances", "0",
    "--max-instances", "1",
    "--cpu", "1",
    "--memory", "512Mi",
    "--cpu-throttling",
    "--cpu-boost",
    "--port", "8080",
    "--timeout", "3600"
)
if ($envVars) {
    $deployArgs += @("--update-env-vars", $envVars)
}

gcloud @deployArgs
if ($LASTEXITCODE -ne 0) {
    Write-Host "[!] Cloud Run deployment failed." -ForegroundColor Red
    exit 1
}

# 7. Sync Cloud Logging metrics and Monitoring dashboards
Write-Host ""
Write-Host "--> Syncing Cloud Logging metrics and Monitoring dashboards..." -ForegroundColor Cyan
python (Join-Path $RepoRoot "scripts\sync_gcp_monitoring.py") --project $ProjectId --service $ServiceName

# 8. Deployment Summary (default *.run.app URL is disabled)
Write-Host ""
Write-Host "==========================================================" -ForegroundColor Green
Write-Host "  DEPLOYMENT SUCCESSFUL!                                  " -ForegroundColor Green
Write-Host "==========================================================" -ForegroundColor Green
Write-Host "Service    : $ServiceName (default *.run.app URL disabled)" -ForegroundColor Cyan
Write-Host "Live App   : https://traitoro.us" -ForegroundColor Cyan
Write-Host "API Docs   : https://traitoro.us/docs" -ForegroundColor Cyan
Write-Host "Scale Mode : Scale-to-Zero (0 idle instances = $0 cost)   " -ForegroundColor DarkGray
Write-Host "Persistence: Supabase PostgreSQL JSONB State Tracking    " -ForegroundColor DarkGray
Write-Host "==========================================================" -ForegroundColor Green
