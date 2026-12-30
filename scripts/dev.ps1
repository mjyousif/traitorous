param(
    [switch]$SeparateWindows,
    [switch]$NoBrowser,
    [switch]$NoDevLogin,
    [switch]$Full,
    [switch]$ResetDb,
    [switch]$StopFull,
    [Parameter(ValueFromRemainingArguments = $true)]
    [string[]]$RemainingArgs
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
$BackendDir = Join-Path $RepoRoot "backend"
$FrontendDir = Join-Path $RepoRoot "frontend"
$VenvPython = Join-Path $RepoRoot ".venv\Scripts\python.exe"

Write-Host "=================================================" -ForegroundColor Cyan
Write-Host "  Diplomacy 1901 Tactical Engine - Local Dev     " -ForegroundColor Cyan
Write-Host "=================================================" -ForegroundColor Cyan

# Check if venv python exists
$PythonCmd = "python"
if (Test-Path $VenvPython) {
    $PythonCmd = $VenvPython
} else {
    $hasUvicorn = & python -c "import uvicorn" 2>$null
    if ($LASTEXITCODE -ne 0) {
        Write-Host "Virtual environment not found. Setting up backend..." -ForegroundColor Yellow
        Push-Location $RepoRoot
        try { uv sync --frozen } finally { Pop-Location }
        $PythonCmd = $VenvPython
    }
}

# Check frontend node_modules (install if missing or stale relative to package.json / package-lock.json)
$NodeModulesDir = Join-Path $FrontendDir "node_modules"
$InstalledLock = Join-Path $NodeModulesDir ".package-lock.json"
$NeedsFrontendInstall = -not (Test-Path $NodeModulesDir) -or -not (Test-Path $InstalledLock)
if (-not $NeedsFrontendInstall) {
    $InstalledTime = (Get-Item $InstalledLock).LastWriteTimeUtc
    foreach ($Manifest in @("package.json", "package-lock.json")) {
        $ManifestPath = Join-Path $FrontendDir $Manifest
        if ((Test-Path $ManifestPath) -and ((Get-Item $ManifestPath).LastWriteTimeUtc -gt $InstalledTime)) {
            $NeedsFrontendInstall = $true
            break
        }
    }
}
if ($NeedsFrontendInstall) {
    Write-Host "Frontend dependencies missing or out of date. Running npm install..." -ForegroundColor Yellow
    Push-Location $FrontendDir
    try {
        npm install
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    } finally {
        Pop-Location
    }
}

# Claude Code reads project skills from .claude/skills; link it to .agents/skills.
& $PythonCmd (Join-Path $PSScriptRoot "link_skills.py")

if ($StopFull) {
    $PythonCmd = if (Test-Path $VenvPython) { $VenvPython } else { "python" }
    Push-Location $RepoRoot
    try {
        & $PythonCmd (Join-Path $PSScriptRoot "quickstart.py") "--stop-full"
    } finally {
        Pop-Location
    }
    exit $LASTEXITCODE
}

$UseFull = $Full -or $ResetDb

if ($SeparateWindows) {
    # quickstart.py builds the rules engine itself. The windows below start the backend directly.
    & $PythonCmd (Join-Path $PSScriptRoot "build_bridge.py")
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

    Write-Host "`nLaunching Backend and Frontend in separate windows..." -ForegroundColor Green
    $BackendEnv = "if (-not `$env:ENVIRONMENT) { `$env:ENVIRONMENT = 'development' }; if (-not `$env:ALLOW_INSECURE_DEV_AUTH) { `$env:ALLOW_INSECURE_DEV_AUTH = 'true' }"
    $FrontendEnv = if ($NoDevLogin) { "`$env:VITE_DEV_LOGIN = '0';" } else { "" }

    $supaInfo = $null
    if ($UseFull) {
        $action = if ($ResetDb) { "reset" } else { "start" }
        Push-Location $RepoRoot
        try {
            $jsonRaw = & $PythonCmd (Join-Path $PSScriptRoot "local_supabase.py") $action "--json"
            if ($LASTEXITCODE -ne 0) { throw "local_supabase.py $action failed with exit code $LASTEXITCODE" }
            $boot = $jsonRaw | ConvertFrom-Json
        } finally {
            Pop-Location
        }
        $supaInfo = $boot.supabase
        $bePairs = $boot.backend_env.PSObject.Properties | ForEach-Object {
            "`$env:$($_.Name) = '$($_.Value -replace "'", "''")'"
        }
        $fePairs = $boot.frontend_env.PSObject.Properties | ForEach-Object {
            "`$env:$($_.Name) = '$($_.Value -replace "'", "''")'"
        }
        $BackendEnv = ($bePairs -join "; ")
        $FrontendEnv = ($fePairs -join "; ") + ";"
    }
    $BackendEnv = "$BackendEnv; if (-not `$env:ENABLE_MAP_STUDIO) { `$env:ENABLE_MAP_STUDIO = 'true' }; if (-not `$env:ENABLE_AERO_THEME) { `$env:ENABLE_AERO_THEME = 'true' }"

    Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$BackendDir'; $BackendEnv; Write-Host 'FastAPI Backend running on http://127.0.0.1:8000' -ForegroundColor Cyan; & '$PythonCmd' -m uvicorn main:app --reload --port 8000"
    Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$FrontendDir'; $FrontendEnv Write-Host 'Vite Frontend running on http://localhost:5173' -ForegroundColor Green; npm run dev"
    
    if (-not $NoBrowser) {
        Start-Sleep -Seconds 2
        Start-Process "http://localhost:5173"
    }
    Write-Host "`nServers started in separate windows." -ForegroundColor Green
    Write-Host "Frontend:        http://localhost:5173" -ForegroundColor Cyan
    Write-Host "Backend:         http://127.0.0.1:8000" -ForegroundColor Cyan
    if ($supaInfo) {
        Write-Host "Supabase API:    $($supaInfo.api_url)" -ForegroundColor Cyan
        Write-Host "Supabase Studio: $($supaInfo.studio_url)" -ForegroundColor Cyan
        Write-Host "Mailpit Inbox:   $($supaInfo.mailpit_url)" -ForegroundColor Cyan
        Write-Host "Dev Login:       $($boot.dev_user.email) / $($boot.dev_user.password)" -ForegroundColor Green
    }
} else {
    $extraArgs = @()
    if ($NoBrowser) {
        $extraArgs += "--no-open"
    }
    if ($NoDevLogin) {
        $extraArgs += "--no-dev-login"
    }
    if ($Full) {
        $extraArgs += "--full"
    }
    if ($ResetDb) {
        $extraArgs += "--reset-db"
    }
    if ($RemainingArgs) {
        $extraArgs += $RemainingArgs
    }
    
    $PythonCmd = if (Test-Path $VenvPython) { $VenvPython } else { "python" }
    Push-Location $RepoRoot
    try {
        & $PythonCmd (Join-Path $PSScriptRoot "quickstart.py") $extraArgs
    } finally {
        Pop-Location
    }
}
