<#
.SYNOPSIS
  Run all backend and frontend tests, typechecks, and build verifications.
#>
param(
    [switch]$BackendOnly,
    [switch]$FrontendOnly,
    [switch]$E2E
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
$BackendDir = Join-Path $RepoRoot "backend"
$FrontendDir = Join-Path $RepoRoot "frontend"

Write-Host "=================================================" -ForegroundColor Cyan
Write-Host "  Traitorous - Full Test Suite & Quality Gates    " -ForegroundColor Cyan
Write-Host "=================================================" -ForegroundColor Cyan

$VenvPython = Join-Path $RepoRoot ".venv\Scripts\python.exe"
$PythonCmd = if (Test-Path $VenvPython) { $VenvPython } else { "python" }

# 1. Rules engine (Go) and Backend Pytest
if (-not $FrontendOnly) {
    Write-Host "`n[1/2] Running Rules Engine Tests (Go) and Backend Tests (Pytest)..." -ForegroundColor Cyan
    Push-Location $RepoRoot
    try {
        & $PythonCmd scripts/build_bridge.py
        if ($LASTEXITCODE -ne 0) { throw "The rules engine did not build" }
        & go -C godip-bridge test ./...
        if ($LASTEXITCODE -ne 0) { throw "Rules engine tests failed with code $LASTEXITCODE" }
        & $PythonCmd -m pytest backend/ -n auto --dist worksteal -v
        if ($LASTEXITCODE -ne 0) { throw "Backend pytest suite failed with code $LASTEXITCODE" }
        Write-Host "[OK] Backend tests passed!" -ForegroundColor Green
    } finally {
        Pop-Location
    }
}

# 2. Frontend Vitest & Build
if (-not $BackendOnly) {
    Write-Host "`n[2/2] Running Frontend Tests & Typecheck..." -ForegroundColor Cyan
    Push-Location $FrontendDir
    try {
        npm test
        if ($LASTEXITCODE -ne 0) { throw "Frontend Vitest suite failed with code $LASTEXITCODE" }

        Write-Host "Running TypeScript typecheck & Vite build..." -ForegroundColor Cyan
        npm run build
        if ($LASTEXITCODE -ne 0) { throw "Frontend build failed with code $LASTEXITCODE" }
        Write-Host "[OK] Frontend tests and build passed!" -ForegroundColor Green
    } finally {
        Pop-Location
    }
}

# 3. Optional E2E Scenario Suite
if ($E2E) {
    Write-Host "`n[3/3] Running Interactive E2E Scenario Suite..." -ForegroundColor Cyan
    Push-Location $RepoRoot
    try {
        & $PythonCmd scripts/e2e_runner.py run --all
        if ($LASTEXITCODE -ne 0) { throw "E2E scenario suite failed with code $LASTEXITCODE" }
        Write-Host "[OK] Interactive E2E suite passed!" -ForegroundColor Green
    } finally {
        Pop-Location
    }
}

Write-Host "`n=================================================" -ForegroundColor Green
Write-Host "  ALL TESTS & CHECKS PASSED!" -ForegroundColor Green
Write-Host "=================================================" -ForegroundColor Green
