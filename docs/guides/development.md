# Local Development & Testing Guide

This guide covers developer workflows, running the local development environment, testing, and debugging the Diplomacy 1901 Tactical Engine & Atlas.

## Contents

- [Prerequisites](#prerequisites)
- [Quickstart (Two-Tier Local Stack)](#quickstart-two-tier-local-stack)
- [Individual Service Workflows](#individual-service-workflows)
- [Code Quality, Linting & Formatting](#code-quality-linting--formatting)
- [Running the Automated Test Suite](#running-the-automated-test-suite)
- [Dependency License Check & Third-Party Notices](#dependency-license-check--third-party-notices)
- [Comparing Rendered Styles Between Two Builds](#comparing-rendered-styles-between-two-builds)
- [LLM-Driven E2E Interactive Testing](#llm-driven-e2e-interactive-testing)
- [Agent Skills (`.agents/skills/`)](#agent-skills-agentsskills)
- [Agent Playtest Harness (`scripts/playtest/`)](#agent-playtest-harness-scriptsplaytest)
- [Repository Governance & Branch Protection (`main`)](#repository-governance--branch-protection-main)
- [Troubleshooting & FAQ](#troubleshooting--faq)

---

## Prerequisites

- **Python**: Version 3.13 or newer, and [uv](https://docs.astral.sh/uv/) (it installs and locks the Python dependencies and can fetch Python itself).
- **Go**: Version 1.25 or newer, from [go.dev/dl](https://go.dev/dl/). It builds the rules engine, `godip-bridge`. CI and the Docker image use Go 1.27.
- **Node.js**: Version 20.19 / 22.12 or newer (with `npm`); Vite 8 needs it. CI and the Docker image use Node 24.
- **Docker Desktop / Docker Engine** *(optional — only needed for Tier 2 Full Offline Local)*.
- **Git** (optional).

---

## Quickstart (Two-Tier Local Stack)

Traitorous supports two local development tiers:

1. **Tier 1 — Quick Local (default, zero Docker)**: Starts immediately using in-memory game state, `backend/.local_maps/` on disk for Map Studio drafts, and `ALLOW_INSECURE_DEV_AUTH=true` local demo sign-in.
2. **Tier 2 — Full Offline Local (`--full` / `-Full`, requires Docker)**: Boots a local Supabase stack (`supabase/config.toml` via Supabase CLI: Postgres 15, PostgREST, GoTrue Auth, Storage `map-assets`, Studio, and Mailpit), runs all migrations, seeds bundled maps and a test user, and wires both servers to real local persistence and JWT verification.

```mermaid
flowchart LR
    L["dev.ps1 / dev.sh / quickstart.py"] --> T1{"--full / -Full?"}
    T1 -->|no: Tier 1| B1["uvicorn :8000<br/>ALLOW_INSECURE_DEV_AUTH=true<br/>ENVIRONMENT=development"]
    T1 -->|no: Tier 1| F1["vite :5173<br/>proxy /api, /ws → :8000"]
    B1 --> Mem["In-memory GAMES<br/>+ backend/.local_maps/"]
    T1 -->|yes: Tier 2| SB["local_supabase.py start<br/>(Supabase CLI in Docker)"]
    SB --> PG["Postgres 15 · PostgREST · GoTrue<br/>Storage · Studio :54323 · Mailpit :54324"]
    SB --> Seed["migrations + bundled maps<br/>+ dev@traitorous.local"]
    SB --> B2["uvicorn :8000<br/>SUPABASE_URL / keys → local stack"]
    SB --> F2["vite :5173<br/>VITE_SUPABASE_* → local stack"]
    B2 --> PG
```

### Tier 1: Quick Local (PowerShell / Bash / Python)

#### Windows (PowerShell)
```powershell
.\scripts\dev.ps1
```
> To run each server in its own separate terminal window:
> ```powershell
> .\scripts\dev.ps1 -SeparateWindows
> ```

#### macOS / Linux / WSL / Git Bash
```bash
./scripts/dev.sh
```

#### Cross-Platform Python Runner
```bash
python scripts/quickstart.py
```

### Tier 2: Full Offline Local (Docker + Supabase)

```powershell
.\scripts\dev.ps1 -Full          # Boot local Supabase + Backend + Frontend
.\scripts\dev.ps1 -ResetDb       # Wipe local DB, replay all migrations, re-seed, and launch
.\scripts\dev.ps1 -StopFull      # Stop the local Supabase Docker containers
```

```bash
./scripts/dev.sh --full          # Or: python scripts/quickstart.py --full
./scripts/dev.sh --reset-db      # Or: python scripts/quickstart.py --reset-db
./scripts/dev.sh --stop-full     # Or: python scripts/quickstart.py --stop-full
```

Also compatible with `-SeparateWindows -Full`. You can manage only the Supabase containers independently with `python scripts/local_supabase.py [start|reset|status|stop]`.

When Full Local is running:
- **App / Map Studio**: `http://localhost:5173` (`/studio`)
- **Backend API**: `http://127.0.0.1:8000`
- **Supabase Gateway**: `http://127.0.0.1:54321` (Postgres on `54322`)
- **Supabase Studio**: `http://127.0.0.1:54323`
- **Mailpit Email Inbox**: `http://127.0.0.1:54324`
- **Pre-seeded Auth Account**: `dev@traitorous.local` / `traitorous1901` (set `LOCAL_DEV_USER_PASSWORD` to seed a different password)

*(Pressing `Ctrl+C` stops Vite and Uvicorn while leaving the Supabase containers warm for fast restarts; run `--stop-full` / `-StopFull` to stop them.)*

### CLI Flags for `quickstart.py`
- `python scripts/quickstart.py --full`: Boot and connect to local Supabase Docker stack (Tier 2 Full Local).
- `python scripts/quickstart.py --reset-db`: Reset local Supabase database and replay migrations cleanly (implies `--full`).
- `python scripts/quickstart.py --stop-full`: Stop local Supabase Docker containers and exit.
- `python scripts/quickstart.py --no-open`: Run servers without launching the web browser.
- `python scripts/quickstart.py --no-dev-login`: Start without the automatic local sign-in. See [Local Demo Sign-In](#local-demo-sign-in).
- `python scripts/quickstart.py --backend-only`: Start only the FastAPI backend on port `8000`.
- `python scripts/quickstart.py --frontend-only`: Start only the Vite dev server on port `5173`.
- `python scripts/quickstart.py --setup-only`: Install the Python venv and npm packages and build the rules engine, without launching servers.
- `python scripts/quickstart.py --test`: Run the complete backend test suite and verify frontend build.

### Local Demo Sign-In
When Supabase is not configured, the sign-in form creates a local demo account. It is stored in the browser, and the frontend sends it to the backend as an unsigned `alg: none` token that expires an hour after each request. The backend refuses an unsigned token without an `exp`, so a hand-made one (a script, a Playwright spec) must carry one.

`backend/security/auth.py` rejects those tokens unless `ALLOW_INSECURE_DEV_AUTH=true`. `ENVIRONMENT=development` or `test` alone no longer enables them, and even with the flag the backend ignores it (and logs an error once) on Cloud Run (`K_SERVICE` is set) or under `ENVIRONMENT=production`. Every launcher above sets the flag, and `ENVIRONMENT=development` for the dev-game seeding, for the backend it starts, so a demo sign-in works out of the box:

- `scripts/quickstart.py` sets them in `backend_env()`. `scripts/dev.sh` and the default path of `scripts/dev.ps1` both run `scripts/quickstart.py`.
- `scripts/dev.ps1` sets them in the backend window for `-SeparateWindows`, which starts Uvicorn directly.

**Skipping the form.** On the dev server the app signs in a throwaway local player on load, with no form, so you can host and join right away. `getInitialAuthUser` in `frontend/src/lib/supabase.ts` creates a `local_dev_<tag>` player the first time a browser profile loads the app, and keeps it in `localStorage` like any demo sign-in. Each profile or incognito window gets its own id, so a second one is a different player and can claim its own seat. It runs only on the Vite dev server (`import.meta.env.DEV`) and only when Supabase is not configured, so a production build leaves it out, and Vitest (`MODE=test`) never runs it. The backend still needs `ALLOW_INSECURE_DEV_AUTH=true` to accept the token, which the launchers set.

To test the signed-out experience (the guest sandbox, the sign-in prompts), start with `python scripts/quickstart.py --no-dev-login` (`.\scripts\dev.ps1 -NoDevLogin`), or set `VITE_DEV_LOGIN=0` when you start Vite by hand. Clear the site's `localStorage` once if a dev player is already saved. `scripts/e2e_runner.py` sets it for the Vite it starts, because the specs expect to begin signed out.

**Local mode.** `ENVIRONMENT=development` (or `test`, which the test suite sets) is also what `backend/runtime_mode.py` calls local mode: only then may a caller with no token create, claim or command a seat, and the test seed endpoint open. On Cloud Run or under `ENVIRONMENT=production` none of these, nor dev tokens, nor `/docs`, turn on, whatever else is set; a process with no `ENVIRONMENT` at all is treated as production. See [Local mode and hosted](../architecture/identity-and-auth.md#local-mode-and-hosted).

A value already in your shell wins. To try the production behavior locally, run `ALLOW_INSECURE_DEV_AUTH=false python scripts/quickstart.py` (or `ENVIRONMENT=production python scripts/quickstart.py`), and a demo sign-in gets a `401`.

### Map Studio Feature Flag (`ENABLE_MAP_STUDIO`)
The Map & Nation Creator Studio (`/studio`, Lobby/Account menu entry points, and `/api/studio/maps/*`) is gated behind the runtime `ENABLE_MAP_STUDIO` environment variable:
- **Production default (`false`)**: `GET /api/features` returns `{"map_studio": false}`, Studio entry points and `/studio` routes are hidden/redirected, and `/api/studio/maps/*` returns `404`.
- **Local dev default (`true`)**: `scripts/quickstart.py`, `scripts/dev.ps1`, `scripts/dev.sh`, and `scripts/e2e_runner.py` default `ENABLE_MAP_STUDIO=true` unless already set in your shell.
- **Testing the disabled state locally**:
  ```powershell
  $env:ENABLE_MAP_STUDIO = "false"; .\scripts\dev.ps1
  ```
- **Toggling in Cloud Run / Terraform / CI**: Update `ENABLE_MAP_STUDIO=true|false` directly on the Cloud Run service (no Docker rebuild required), set `vars.ENABLE_MAP_STUDIO` in GitHub Actions, or set `enable_map_studio = true` in `terraform/terraform.tfvars`. See [Runtime Feature Flags Architecture & Runbook](../architecture/feature-flags.md) for full details.

`ENABLE_AERO_THEME` gates the Frutiger Aero theme the same way: off in production, on in the local launchers unless your shell sets it.

> [!WARNING]
> With this flag the backend trusts unsigned tokens, and it also reads other tokens without checking their signature if it has no Supabase keys, so anyone who can reach it can act as any player. It belongs on a local machine only. Never set `ALLOW_INSECURE_DEV_AUTH=true`, `ENVIRONMENT=development` or `ENVIRONMENT=test` in `scripts/deploy.*`, `terraform/`, the `Dockerfile` or CI. The deployed container runs Uvicorn directly, so it never gets the flag from these launchers, and a flag that did leak into Cloud Run would be ignored.

---

## Individual Service Workflows

### 1. Backend Service (`backend/`)
```bash
# Create .venv and install the locked dependencies (runtime plus pytest and Ruff), from the repo root
uv sync

# Build the rules engine (needs Go; takes a moment when nothing has changed)
uv run python scripts/build_bridge.py

# Run dev server with auto-reload (no activation needed; `uv run` uses .venv)
cd backend
uv run uvicorn main:app --reload --host 127.0.0.1 --port 8000
```

Starting Uvicorn by hand skips the launchers, so to use a [local demo sign-in](#local-demo-sign-in) set the flag yourself first:
```bash
export ENVIRONMENT=development ALLOW_INSECURE_DEV_AUTH=true      # macOS/Linux
```
```powershell
$env:ENVIRONMENT = "development"; $env:ALLOW_INSECURE_DEV_AUTH = "true"    # Windows PowerShell
```
With `ENVIRONMENT=development` the server seeds the dev games on startup; set `SEED_DEV_GAMES=0` to start with none.

#### Changing Python dependencies
Dependencies live in the root `pyproject.toml` (runtime ranges under `[project].dependencies`, pytest and Ruff in the `dev` group) and are pinned with hashes in `uv.lock`. The Docker image runs `uv sync --locked --no-dev`, so two builds of one commit install the same files and a stale lock fails the build.
```bash
uv add <package>             # add a runtime dependency (cap it below its next major version)
uv add --dev <package>       # add a dev tool
uv lock --upgrade            # newest versions the ranges allow
uv lock --upgrade-package X  # move one package
```
Commit `pyproject.toml` and `uv.lock` together. The image is Python 3.13, so keep `requires-python` at `>=3.13`.

#### The rules engine (`godip-bridge/`)
The rules of the game are in [`zond/godip`](https://github.com/zond/godip), a Go library, and `godip-bridge/` is the small Go program through which the backend uses it (see [The `godip-bridge` Program](../backend/adjudicator.md#2-the-godip-bridge-program)). The dev, test and E2E scripts build it for you. By hand:
```bash
uv run python scripts/build_bridge.py   # builds godip-bridge/bin/godip-bridge, where the backend looks for it
cd godip-bridge
gofmt -l .   # lists files that are not formatted
go vet ./... && go test ./...
```
- A running backend keeps the program it started with, and `--reload` does not watch Go files. Restart the backend after a rebuild.
- `GODIP_BRIDGE_BIN` names another program to run instead, as the Docker image does.
- To move godip to a newer version, run `go get github.com/zond/godip@<version> && go mod tidy` in `godip-bridge/`, run the Go tests and `backend/tests/unit/engine/`, and commit `go.mod` and `go.sum` together. A new module also needs an entry in the license policy (see [Dependency License Check](#dependency-license-check--third-party-notices)).

### 2. Frontend Application (`frontend/`)
```bash
cd frontend

# Install npm dependencies (first time)
npm install

# Start Vite dev server with Hot Module Replacement (HMR)
npm run dev

# Run TypeScript typecheck and production build
npm run build
```

**Game links in dev.** A multiplayer match is at `/game/<id>` (for example `http://localhost:5173/game/mp_a1b2c3`), and the Vite dev server serves `index.html` for it, so a link or a reload opens the game. Use **Copy game link** in the in-game `Game Settings` menu to get one. A link holds only the game id: a private match asks for its passcode in Join with code. With the demo sign-in each browser profile is its own player, so open a link in a private window to see it as a signed-out visitor. See [Game Links & Routing](../frontend/state-management.md#game-links--routing-usegameroute).

### 3. Configuring Supabase Auth (Optional)
To test cloud authentication locally rather than default local dev mode:
1. Create `frontend/.env` (modeled after `frontend/.env.example`):
   ```env
   VITE_SUPABASE_URL=https://<your-project-ref>.supabase.co
   VITE_SUPABASE_ANON_KEY=<your-anon-public-key>
   ```
2. Restart the frontend dev server. The app will detect the credentials and switch to cloud Supabase authentication.

**Passkeys locally.** The production project's passkey relying party is `traitoro.us`, so browsers refuse its passkeys on `localhost`. To try passkeys on the dev server, use a separate Supabase project with **Authentication → Passkeys** enabled, relying party ID `localhost` and allowed origin `http://localhost:5173`. In local demo mode the passkey UI is hidden. See [Passkeys](../architecture/identity-and-auth.md#passkeys).

### 4. Map Pack Configuration & Seeding
Map Packs live under `maps/<map_id>/` (defaulting to `maps/europe_1901/`) and can be served either from disk or from Supabase `public.map_packs` + `map-assets` Storage:
- **Validate local Map Packs (`--dry-run`)**:
  ```bash
  uv run python scripts/seed_maps.py --dry-run
  ```
- **Seed/update Supabase Map Packs**:
  ```bash
  uv run python scripts/seed_maps.py
  ```
  *(Requires `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`; automatically runs on deploy in CI/CD and `scripts/deploy.{ps1,sh}`.)*
- **Backfill finished games' stats records** (issue #492; idempotent, also re-records rows with an older `record_version`):
  ```bash
  uv run python scripts/backfill_game_results.py --dry-run
  uv run python scripts/backfill_game_results.py
  ```
  *(Requires `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` and the `20261206000000_game_results.sql` migration. Not run on deploy: games are recorded when they are won, and an older finished game is recorded the first time its War Ledger is opened.)*
- **Runtime overrides**: `MAP_STORE_BACKEND` (`auto` default | `local` | `supabase`), `MAPS_DIR` (local folder override), `CUSTOM_MAPS_DIR` (where Studio-published maps are saved without Supabase, default `backend/.local_maps/`), `MAP_CACHE_TTL_SECONDS` (default `300.0`), and `MAP_ASSETS_BASE_URL` (CDN/GCS public asset root). See [Authoring, Validating & Seeding Custom Map Packs](custom-maps.md).

---

## Code Quality, Linting & Formatting

Static analysis, linting, and formatting checks are decoupled from runtime tests:

### Unified Linting & Formatting Runners
- **Run Linters & Typecheck**:
  ```bash
  ./scripts/lint.sh
  # Windows PowerShell:
  .\scripts\lint.ps1
  ```
- **Check Formatting (Dry-Run)**:
  ```bash
  ./scripts/format.sh --check
  # Windows PowerShell:
  .\scripts\format.ps1 -Check
  ```
- **Apply Formatting**:
  ```bash
  ./scripts/format.sh
  # Windows PowerShell:
  .\scripts\format.ps1
  ```

### Individual Service Tooling
- **Backend (Python)**:
  - Linter & Formatter: **Ruff** (configured via `pyproject.toml`).
  - Run lint: `ruff check backend/`
  - Run format check: `ruff format --check backend/`
  - Apply format: `ruff format backend/`
- **Frontend (TypeScript & React)**:
  - Linter & Formatter: **Biome** (configured via `frontend/biome.jsonc`).
  - Typecheck: `npm run typecheck` (`tsc --noEmit`)
  - Run lint: `npm run lint`
  - Run format check: `npm run format:check`
  - Apply format: `npm run format`

---

## Running the Automated Test Suite

### Unified Test Runner (Single Command)
Run the rules engine's Go tests, all backend pytest suites, frontend Vitest unit tests, TypeScript typechecks, and production bundle verification in one shot:
```powershell
# Windows
.\scripts\test.ps1
```
```bash
# Linux / macOS
./scripts/test.sh
```

### Running Backend Tests (`pytest`)
The suites live in `backend/tests/`, split into `unit/` (one module at a time, mirroring the packages) and `integration/` (the app through HTTP and the game socket). [docs/backend/README.md](../backend/README.md#running-backend-tests) describes the layout.

WebSocket tests read messages with `receive_json(ws)` from `backend/tests/ws_testing.py` rather than `ws.receive_json()`. Starlette's test client waits forever for a message, so a broadcast the server never sends would hang the run; the helper fails the test after 5 seconds instead. In CI every job also has a `timeout-minutes` limit.

Adding a migration under `supabase/migrations/`: take a timestamp newer than the last file's, write it so a second run changes nothing (CI applies every file twice, and the deploy re-runs them all), and let `backend/tests/unit/test_migrations.py` catch a repeated version.

A match created through the API starts in its waiting room. Most tests play it at once, so the autouse fixture `skip_the_waiting_room` creates their matches already open; a test of the waiting room is marked `@pytest.mark.waiting_room` (see [docs/backend/README.md](../backend/README.md#running-backend-tests)).

Run all tests from the repository root. They play on the real rules engine, so build it first and again after changing it:
```bash
python scripts/build_bridge.py
python -m pytest backend/ -v
```

### Running Rules Engine Tests (`go test`)
The tests of `godip-bridge/` play the official DATC cases on this app's own map, the [rulings](../backend/adjudicator.md#5-rulings) of this app, and random maps:
```bash
cd godip-bridge
go test ./...
```

### Running Frontend Tests (`Vitest`)
Run every frontend unit test:
```bash
cd frontend
npm test
```

Tests run in node by default. A hook or component test that needs a DOM starts with `// @vitest-environment jsdom` and uses Testing Library (`renderHook`, `render`, `screen` and `userEvent`). `src/test/setup.ts` loads the jest-dom matchers and cleans up after each test. `src/hooks/useDisplayPrefs.test.ts` is a worked example that mocks `lib/supabase` and drives `renderHook`'s `rerender` and `storage` events. See [docs/frontend/README.md](../frontend/README.md#unit-testing-vitest).

### Running Frontend Typechecks & Build Verification
Ensure zero type regressions or API model drifts exist:
```bash
cd frontend
npx tsc --noEmit
npm run build
```

---

## Dependency License Check & Third-Party Notices

Every dependency that ships with Traitorous must carry a license we may ship. The `Dependency Licences` CI job runs `scripts/check_licenses.py`, which fails on a runtime dependency whose license is not in the allowlist in [`scripts/license_policy.json`](../../scripts/license_policy.json), or whose license it cannot read:

- **Python**: the packages `uv export --no-dev` lists for `uv.lock`, read from the installed environment's metadata (`License-Expression`, then a short `License` field, then the license classifiers). A package only installed on another platform (`uvloop` on Windows, `colorama` on Linux) is reported as skipped.
- **npm**: the production packages in `frontend/package-lock.json` (those not marked `dev`), read from the lockfile's `license` field. Dev tools never reach the bundle and are not checked.
- **Go**: the modules in `godip-bridge/go.mod`. A Go module declares no license, so each has an entry under `overrides.go` that names the one in its LICENSE file.

AGPL-3.0 is not on the allowlist. Its section 13 makes a hosted site offer its source for as long as any part of it is under that license, and the project does not take that on through a dependency. GPL-3.0 has no such section and is allowed.

An SPDX expression passes when it is satisfied by the allowlist: `MIT OR SSPL-1.0` passes, `MIT AND SSPL-1.0` does not. Run it before adding a dependency:
```bash
uv run python scripts/check_licenses.py check
```

When it fails, decide which case it is:
- **The license is fine to ship** (a permissive license, or a GPL-3.0-compatible copyleft one other than the AGPL): add its SPDX id to `allowed`.
- **It is a new Go module**: read its LICENSE file and add an entry under `overrides.go`.
- **The metadata is wrong or vague** (an unversioned "BSD License" classifier, a free-text `License` field): read the package's license file and add an entry under `overrides.python` or `overrides.npm` with the real SPDX id and a `reason`.
- **The license is not compatible** (AGPL, proprietary, SSPL, BUSL, Commons Clause, a non-commercial Creative Commons license, GPL-2.0-only): don't take the dependency.

The license texts the permissive licenses require travel with what we ship. `npm run build` ends with `frontend/scripts/third-party-notices.mjs`, which writes `dist/third-party-notices/frontend.txt` (every production npm package, its license and its license files), and the Docker image adds `static/third-party-notices/backend.txt` (`check_licenses.py notices`, run in the `--no-dev` runtime environment) and `static/third-party-notices/godip-bridge.txt` (Go and every module in the bridge, from `go run ./internal/notices` in `godip-bridge/`). The server serves all three under `/third-party-notices/`. Map art, fonts and portraits are credited in [ATTRIBUTION.md](../../ATTRIBUTION.md).

---

## Comparing Rendered Styles Between Two Builds

`scripts/compare_styles.mjs` compares every element's box, scroll size, computed style and active `::before`/`::after`, plus forced `:hover`, `:active`, `:focus` and `:focus-visible`, between two built `frontend/dist` folders (for example `main` and your branch) at 1440x900 (mouse) and 390x844 (touch and mouse). Use it to prove a stylesheet refactor shows no visible change.

```bash
# Build main's dist first and keep it outside your worktree, start the backend on :8000, then:
node scripts/compare_styles.mjs --main <main-dist-dir> --api-port 8000 --suite core
node scripts/compare_styles.mjs --main <main-dist-dir> --api-port 8000 --scenes <scenes.mjs> --mobile-only
```

`--suite` picks a built-in set (`tools`, `lobby`, `core`); `--scenes` takes a module exporting `{ forcedSelectors, includeSvg, run({ page, baseUrl, viewport, hasTouch, snap }) }`. `includeSvg: true` also records everything inside the map's `<svg>`, which is skipped by default. Selectors in a scenes file must work on both builds, so use attributes, roles and text, not module class names.

### Measuring Map Pan and Zoom

`scripts/bench_map_camera.mjs` measures how smoothly the sandbox board pans and zooms, in the installed Chrome and Firefox, each with and without GPU compositing (`chrome-gpu`, `chrome-cpu`, `firefox-gpu`, `firefox-cpu`), in the Classic and Lamplit map looks. Every run is in a visible window at 1440x900 and a device pixel ratio of 1.25. It moves the camera every animation frame, as dragging does, and reports frames per second with the median and 95th-percentile frame time. Firefox is driven over WebDriver BiDi with a fresh profile, because Playwright's own Firefox build doesn't pace frames by its software renderer. `firefox-cpu` sets `layers.acceleration.disabled`, the "Use hardware acceleration when available" setting. Firefox is looked for at its default Windows path; pass `--firefox <exe>` or set `FIREFOX_BIN` elsewhere.

```bash
# Serve a production build (and the backend it proxies to), then:
cd frontend && VITE_API_TARGET=http://127.0.0.1:8000 npx vite preview --port 4173
node scripts/bench_map_camera.mjs --url http://localhost:4173 --out bench.json --shots shots/
```

`--browsers` and `--themes` narrow the run, `--shots` saves each board at rest and at 4x zoom for a pixel comparison, and `--css` or `--js-file` try a change on the page before measuring. Run `main` and your branch one after the other, never at once, since they share the CPU.

## LLM-Driven E2E Interactive Testing

Traitorous includes an interactive end-to-end (E2E) testing framework designed for AI coding agents and human developers. Unlike rigid visual regression tests that break when styling changes, this framework executes realistic user journeys, captures viewport screenshots at each step, logs runtime console/page telemetry, and allows visual and semantic inspection.

### Browser Prerequisites
By default, `frontend/playwright.config.ts` uses system Google Chrome (`channel: 'chrome'`). If Google Chrome is not installed on your machine, you can override the browser channel with `PLAYWRIGHT_CHANNEL=none` (or `PLAYWRIGHT_CHANNEL=chromium`) after installing Playwright's Chromium binary (`npx playwright install chromium` in `frontend/`).

### Running Interactive Scenarios
```mermaid
flowchart LR
    Run["e2e_runner.py run &lt;name&gt;"] --> Disc["Discover frontend/e2e/*.spec.ts<br/>by // @scenario, @alias, @order"]
    Disc --> Up{"Servers on<br/>:8000 / :5173?"}
    Up -->|no| Start["Start backend (dev auth)<br/>and Vite"]
    Up -->|yes| PW
    Start --> PW["npx playwright test &lt;spec&gt;"]
    PW --> Rec["ScenarioRecorder<br/>recordStep → screenshots"]
    Rec --> Out["artifacts/e2e/&lt;recorder name&gt;/<br/>*.png + summary.json"]
```

Use the cross-platform runner (`scripts/e2e_runner.py`), which auto-detects and launches the backend (with `ENVIRONMENT=development` and `ALLOW_INSECURE_DEV_AUTH=true`) and frontend dev servers if not already running:

```bash
# List all available scenarios:
python scripts/e2e_runner.py list

# Run a specific scenario:
python scripts/e2e_runner.py run movement
python scripts/e2e_runner.py run mobile

# Watch the browser interactively (headed mode):
python scripts/e2e_runner.py run movement --headed

# Run the complete E2E scenario suite:
python scripts/e2e_runner.py run --all

# The suite as CI runs it: a production build (served by `vite preview` on :4173), no step screenshots:
python scripts/e2e_runner.py run --all --built --no-screenshots
```

**Parallel runs.** Spec files run in parallel (`workers`: half the CPU cores locally, 2 on CI, or `--workers N` / `E2E_WORKERS`), while the tests inside one file run in order, because they share that file's players. Keep specs independent of each other:

- Make every game, sandbox and user a spec needs (`createSandbox`, `createMatch`, ids with `Date.now()`), never reuse a fixed game id, and give each file its own player ids.
- Never assert on global lists as a whole (the lobby browser, search results): other workers' games show up there. Filter to the test's own rows.
- Wait on a state (`expect(...)`, `expect.poll`, `waitForSettled` for an element that slides) instead of `waitForTimeout`. `recordStep` keeps its short settle only when it takes a picture.
- Motion stays on (no `reducedMotion`): the camera tween decides when some flows move on, so turning it off changes behavior, not just timing.

On CI a failed test is retried once and reported as flaky. Its screenshot, trace (`npx playwright show-trace`) and page snapshot are in the job's `e2e-artifacts` upload.

### Adding a Scenario
Add `frontend/e2e/<topic>.spec.ts` that starts with two header comments, and the runner picks it up for `list`, `run <name>` and `run --all` with no other registration:
```ts
// @scenario <short name>
// @description <one line shown by 'list'>
// @alias <optional extra name>   (optional, repeatable)
// @order <optional number>       (optional position in 'list' and 'run --all')
```
Use the file name (without `.spec.ts`) as the `ScenarioRecorder` name, because that is the artifacts folder. The file name also works as a long alias, and duplicate names fail at startup. Then add a row to the catalog below.

### Scenario Catalog & Artifacts
| Scenario | Focus Area | Step Screenshots Saved In |
| :--- | :--- | :--- |
| `movement` | Map province moves, Support vectors, Hold toggles, turn advance, Admin rollback | `artifacts/e2e/movement_and_orders/` |
| `sandbox` | The new game page's sign-up prompt for a guest, then a Saved Sandbox from the lobby: every nation ordered from one list, orders kept when reopened from the lobby | `artifacts/e2e/sandbox_isolation/` |
| `blunder` | Self-bounce detection, then on a seat in a match: Clear All's confirmation, Sanity Check modal, override flow; the browser's Back button closing open dialogs, desktop and phone; and the INFO note on supporting another power's unit, which leaks none of its orders (aliases: `blunder_sanity`, `foreign_support`) | `artifacts/e2e/blunder_sanity_modal/`, `back_closes_dialogs/`, `foreign_support/` |
| `retreats` | Dislodged unit ring, valid retreat selection, Fall advance | `artifacts/e2e/retreats_dislodgement/` |
| `builds` | Winter adjustments, Army/Fleet builds, bicoastal STP/NC Fleet build, deficit disband; on a phone, a build through the docked unit bar | `artifacts/e2e/winter_builds/`, `winter_builds_phone/` |
| `losses` | In a match: a fleet destroyed with no retreat, the Retreat menu, winter disbands and builds not yet chosen, a waived center, blocked builds, and the units a winter took, each on desktop and phone | `artifacts/e2e/losses_retreat/`, `losses_disbands/`, `losses_builds/` |
| `mobile` | The phone game screen in a match (390x844, touch taps): full-width map, the order sheet (Finalize, Clear, the order check), the top bar's menus, ≡ tools drawer, docked unit bar, card-to-map selection, a move by tap, back to the lobby. Each feature's own scenario covers its phone layout too | `artifacts/e2e/mobile_compact_hud/` |
| `lobby_home` | Homepage for a player with games: the map hero of the game that needs them, the other-games strip, the ⋯ leave menu, the phone layout, a second player who is sent no board and no private game, and a fresh load (phone and desktop, and a `/game/<id>` deep link) that goes from placeholders to the real lobby without a frame of the sign-in page or the no-games layout; a new player's phone lobby and Join with code | `artifacts/e2e/lobby_home/`, `lobby_home_newcomer_phone/` |
| `history` | Turn history: a resolved bounce shown with every nation's orders, nation chips, the read-only orders panel, back to live; on a phone from the top-bar chronicle, with the sheet's filters and a pinned order | `artifacts/e2e/turn_history/`, `turn_history_phone/` |
| `openings` | Spring 1901 book openings: the Openings button beside Clear All, the list in place of the unit cards with strengths, weaknesses and sources, a preview on the map, Use these orders filling in a seated player's orders (hidden from the other player) and, in Hypothetical Mode, only the private copy's; the button gone in Fall 1901; and the phone sheet | `artifacts/e2e/openings/`, `artifacts/e2e/openings_phone/` |
| `press` | Press (chat) between three seated players: public box, a private thread the third player is never served, one-way anonymous messages in the recipient's Backchannel inbox, anonymous messages in a group thread and the public box, province links lighting the map, unread badges, the phone drawer, the same seat on two devices, and a move suggestion drawn on the map and taken into the recipient's orders | `artifacts/e2e/press/`, `press_phone/`, `press_cross_device/`, `press_suggestion/` |
| `lobby_browser` | Lobby game browser with two players (desktop 1440x900 and a phone guest at 390x844): open, full, country and turn filters, a private campaign never listed, opening a row and claiming a seat, the guest's seat strip turning taken live, the guest's claim asking to sign in, the guest landing and the lobby footer fitting the phone at default and 150% text size, and Resume on the player's own game | `artifacts/e2e/lobby_browser/` |
| `spectate` | Watching without a seat: a signed-out visitor watches a public game from the browser (no hidden orders, nothing to order, public press only), a private game through Join with code, and on a phone; game links: `/game/<id>` watched signed out, reload keeps the game and Back returns to the lobby, Copy game link, a private link opening Join with code with the Game ID filled in, a seated player's link resuming their seat, and the link and passcode in a new private game's waiting room | `artifacts/e2e/spectate/` |
| `convoy_scenarios` | Authoritative convoy reachability: a convoy ordered on the map with sea zones never lit or orderable as landings, ocean-blue potential/chained vs solid-green active highlights, dead-end path filtering, broken chains, 4-ship Trans-Med convoy, bicoastal landings, and a convoy that takes a longer route than it needs (chosen, ordered without a warning, and resolved) | `artifacts/e2e/convoy_scenarios/` |
| `admin_resolve_turn` | Admin Direct-Edit board changes (ownership, spawn, relocate, undo) with concurrent player orders and finalization, Fog-of-War & order preservation, force-resolve turn, and `AdminActionWarningModal` acknowledgment (aliases: `admin`, `admin_board_edit`) | `artifacts/e2e/admin_resolve_turn/` |
| `search_and_profiles` | Global search (Ctrl+K, filter chips, a private game found by invite code) and the user profile pages (`/users/:username`, `/profile`) | `artifacts/e2e/search_and_profiles/` |
| `map_studio` | Map & Nation Creator Studio (needs `ENABLE_MAP_STUDIO`): crop a region of the world, place provinces, redraw borders, set up a nation called USA, design a flag, save, validate, playtest in a sandbox, reopen in a fresh tab, publish, host a match on it (its waiting room shows the map's countries), then the rules lock and Fork as v2; desktop and phone | `artifacts/e2e/map_studio/` |
| `new_game` | The new game page at `/new` and the waiting room: the essentials, the starting board and At a glance, a press rule, creating into the waiting room, Start locked while the host is alone, a second player joining live, the host's Start and the rule in force on the board, remembered settings and Reset, and the phone layout of both pages | `artifacts/e2e/new_game/` |
| `admin_turn_clock` | Host turn-clock overrides from Turn and Clock Settings: start, end the vote with a set time, nudge, pause and resume (what players see), new clock lengths, clock off; desktop and phone (aliases: `clock`, `timer`) | `artifacts/e2e/admin_turn_clock/` |
| `stats` | The public Statistics page (`/stats`): three matches won through the API, then country results, common moves, hot spots, the alliances matrix and the locked openings panel, on desktop and phone | `artifacts/e2e/stats/` |
| `legal` | The Privacy Policy (`/privacy`) and Terms of Service (`/terms`): their links from the lobby footer, the guest landing, the sign-in modal and the account menu (new tabs), each page on desktop (the Terms' copyright section too), Back to Lobby and browser Back, then the phone layout (aliases: `privacy`, `terms`) | `artifacts/e2e/legal/` |
| `draw` | Unanimous draw: France proposes a draw from the right sidebar listing every power still in the game, Germany accepts on a phone, England sees it is the last to answer, and only once England accepts does the game end with the Draw modal and the DRAW top-bar pill | `artifacts/e2e/draw/` |
| `game_over` | Game Over modal at 18+ supply centers, inspecting the final board, and reopening it from the top-bar winner pill | `artifacts/e2e/game_over/` |
| `end_year` | A game with an end year and quiet phases, on desktop and phone: both options on `/new`, the final year in the lobby, waiting room and standings, press closed during builds, and the Game Over modal for an end-year win and tie | `artifacts/e2e/end_year/` |
| `account_deletion` | Account Settings' Delete Account card: the typed `DELETE` confirmation, deleting, back to the lobby signed out with the old token refused, the rival's live match still running without France's player; then the phone layout | `artifacts/e2e/account_deletion/`, `artifacts/e2e/account_deletion_mobile/` |
| `account_credentials` | Account Settings' Notifications card (turn emails off and on), Sign-in card (change password and email) and Sign-In dialog's Forgot password? flow; desktop and phone | `artifacts/e2e/account_credentials/`, `artifacts/e2e/account_credentials_mobile/` |
| `top_bar_menu` | Top-bar Game Settings (Saved Sandbox, Administrator) and Account menu (profile, the Display Settings entry, Account Settings, Switch Game, Sign Out, with the sign-out toast clear of the guest landing's brand and closed by a tap), and signing out on a phone at 150% text size with the guest landing still fitting the screen and the toast at the bottom | `artifacts/e2e/top_bar_menu/` |
| `sidebars` | The board sidebars: folded to their rails (the left one blending into the map's controls) and opened with the panel at its final layout from the first frame; folded by themselves at tablet widths (aliases: `sidebar_reveal`, `collapsible_sidebar`, `tablet`) | `artifacts/e2e/sidebars/`, `sidebars_tablet/` |
| `display_settings` | Display Settings, each section once: the map options button and smooth zoom (kept after a reload), Spacing, sound switches, the piece style preview, territory names, unit size and Reset; desktop and phone (aliases: `unit_size`, `map_options`) | `artifacts/e2e/display_settings/`, `display_settings_phone/` |
| `themes` | Interface themes and the map looks they pick: the Theme choice in Display Settings' Board Appearance tab, Frutiger Aero's bubbles on the Pearl map, 1901's Kriegsspiel blocks on the Lamplit map, the player's own marks on the theme's pieces, Default on Classic, the theme kept after a reload, back to Default with the player's own piece style; then in a 1901 match the wax seal on Finalize (gone once finalized, back on unlock), the lobby card framed in brass over the Lamplit look, and Default unchanged; desktop and phone (alias: `map_looks`) | `artifacts/e2e/themes/`, `artifacts/e2e/themes_match/` |
| `clock_votes` | The players' side of the turn clock with four players: the live vote (a vote changed, a tie going to the longer length), 5 more minutes asked for, withdrawn and added by a supermajority, and a long-term game paused by request and resumed once everyone readies up from the top bar's clock button; desktop and phone (alias: `votes`) | `artifacts/e2e/clock_votes/` |
| `waiting_room` | Host Kick, Ban, and Unban in a waiting room: Kick opens the seat and lets the phone player rejoin, Ban blocks rejoin and lists in Banned Players, Unban restores rejoin (alias: `remove_player`) | `artifacts/e2e/waiting_room/` |
| `participant_moderation` | Mid-match host participant moderation: Kick (Civil Disorder + rejoin), Ban (Civil Disorder + rejoin refused + Banned Players), and Unban across desktop and phone | `artifacts/e2e/participant_moderation/` |
| `surrender` | Surrender from Game Settings: England stays to watch in Civil Disorder (its orders refused, press read-only), Germany on a phone keeps the position, then surrenders and leaves, and the host sees both marked CD | `artifacts/e2e/surrender/` |

CI runs the whole suite on every PR: the `E2E Tests (Playwright)` job in `.github/workflows/ci.yml` runs `e2e_runner.py run --all --built --no-screenshots` with bundled Chromium and uploads `artifacts/e2e/` and `frontend/test-results/` when it fails. The deploy does not wait for it. To switch the job off without a commit, set the repository variable `E2E_TESTS` to `off` (`gh variable set E2E_TESTS --body off`; delete it or set anything else to turn it back on); the job then shows as skipped. Run the scenarios your change touches locally before pushing.

Each scenario exports a `summary.json` containing the execution status (`PASSED`/`FAILED`), step-by-step screenshot paths, and any browser console or uncaught page runtime errors.

### Rendering Turn Emails

Emails are not screens, so no E2E scenario covers them. `scripts/render_turn_emails.py` builds one sample of each kind of turn email (a running clock, retreats, Adjustments with no clock, game over) with the real `build_message`, wraps it in a plain inbox frame showing the sender and subject, and screenshots it at desktop and phone sizes with Playwright's Chrome from `frontend/node_modules`:

```powershell
python scripts/render_turn_emails.py --ref origin/main
python scripts/render_turn_emails.py
```

The first writes `before_*` files from `turn_email.py` as of the ref, the second `after_*` files from the checkout, into `artifacts/e2e/turn_email/`. `--no-screenshots` writes only the HTML pages. The frame is not any real mail client: it shows the email's own HTML and subject, not how Gmail or Outlook will style or summarize them.

---

## Agent Skills (`.agents/skills/`)

Project skills (playbooks for agents) live in one place, `.agents/skills/<name>/SKILL.md`, and are listed in the skills table in `AGENTS.md` section 4 (Project Skills). Agents that scan `.agents/skills/` find them there.

Claude Code reads project skills from `.claude/skills/` instead. `scripts/link_skills.py` makes `.claude/skills` a link to `.agents/skills`, so both read the same files:

| Platform | Link | Needs |
| :--- | :--- | :--- |
| Windows | Directory junction (`mklink /J`) | Nothing: no admin rights or Developer Mode |
| macOS / Linux | Relative symlink to `../.agents/skills` | Nothing |

- The link is git-ignored, so git never stores a symlink and Windows checkouts are not affected by `core.symlinks`.
- It is made by the `SessionStart` hook in the committed `.claude/settings.json` (once you trust the folder), and by `scripts/dev.ps1`, `scripts/dev.sh` / `quickstart.py` and `scripts/setup.sh`. Run `python scripts/link_skills.py` to make it yourself. The script is safe to rerun.
- Claude Code reads skills when a session starts, so the first session in a fresh clone or worktree may start before the hook makes the link. Later sessions load the skills.
- If `.claude/skills` is already a real folder, the script leaves it alone and warns, since it may hold your own skills.
- Never copy a skill into `.claude/skills`. Add or edit it in `.agents/skills/` and add its row to the `AGENTS.md` table; `backend/tests/unit/test_agent_docs.py` fails if the table and the folders drift.

### Security review

The `security-audit` skill reviews changes for ways the site or its players could be attacked. It runs in three places:

- **While working**: agents load it for security-relevant changes, and `verify-change` asks for it before a PR.
- **On pull requests**: `.github/workflows/security-review.yml` runs it when a PR touches one of the paths listed there. When you add a folder that handles sign-in, untrusted input, stored data or deployment, add it to that list. It uses the same `CLAUDE_CODE_OAUTH_TOKEN` secret as the general review, and does not run on drafts, forks or Dependabot PRs.
- **On request**: ask for a full audit with `/security-audit`.

**Invariant**: This repository is public, so details of a hole that is already live never go in a PR, issue, commit or committed file until the fix is deployed.

---

## Agent Playtest Harness (`scripts/playtest/`)

A Game Master agent can run a full game between seven agent players against the real backend, to find bugs that only show up in play. It talks to the API only, so it does not cover the UI, the game socket, the turn clock or Supabase persistence.

| File | Purpose |
| :--- | :--- |
| `GM_PROMPT.md` | The prompt for the Game Master session: budget rules, setup, the per-phase loop, what to check and what to deliver. |
| `sim_client.py` | The players' CLI for one seat: `state`, `orders`, `finalize`, `press-read`, `press-send`, `history`. Run it with no arguments for the order syntax. `--self-test` plays a scripted 1901 on a fresh game. |
| `selftest.py` | The scripted year behind `--self-test`: moves, a dislodgement and its retreat, builds, a waive and a disband, through the players' own commands. Run it before any agent starts: `SIM_API=http://127.0.0.1:8020 python3 scripts/playtest/sim_client.py --self-test`. |
| `gmtool.py` | Game Master views: one resolved turn with every order and its result (`hist N`), center counts (`sc`), a fog-of-war check (`probe POWER`) and `units`. |
| `watch.py` | A read-only spectator page (`python3 scripts/playtest/watch.py 8021`) showing every power's live orders and all press. |

The scripts read `SIM_API` (default `http://127.0.0.1:8020`) and `SIM_GAME`; `sim_client.py` also reads `SIM_POWER`. They sign in with the local demo token, so the backend must run with `ALLOW_INSECURE_DEV_AUTH=true` (see [Local Demo Sign-In](#local-demo-sign-in)). Never point them at a deployed server. A run writes its notes, log and report to `artifacts/playtest/<timestamp>/`, which is gitignored.

---

## Repository Governance & Branch Protection (`main`)

The `main` branch is protected with automated quality gates and configuration-as-code managed via [`.github/settings.yml`](../../.github/settings.yml):

- **Pull Request Required**: Direct pushes to `main` are blocked; all changes must arrive via a pull request.
- **Mandatory PR Approvals**: Requires at least 1 approving code review before merging (`required_approving_review_count: 1`).
- **Dismiss Stale Approvals**: New commits pushed to an open pull request automatically invalidate previous approvals.
- **Required Status Checks**: Continuous integration checks must pass prior to merge:
  - `Backend Tests (Pytest)`
  - `Frontend Tests & Build Check`
  - `Dependency Licences`
- **Squash and Merge Enforced**: All PRs are squash-merged into clean, single-commit summaries using the PR title and description body. Merge commits and rebase merges are disabled.
- **Automatic Branch Cleanup**: Head branches are automatically deleted upon PR merge (`delete_branch_on_merge: true`).

---

## Troubleshooting & FAQ

### Port 8000 or 5173 Already in Use
- Terminate dangling Python or Node processes:
  ```powershell
  # Windows PowerShell
  Get-Process -Name python, node -ErrorAction SilentlyContinue | Stop-Process
  ```
  ```bash
  # Linux/macOS
  killall python uvicorn node
  ```

### "The rules engine is not built" or "Go is required to build the rules engine"
- Install Go from [go.dev/dl](https://go.dev/dl/), open a new terminal, and run `python scripts/build_bridge.py`. The dev scripts do that by themselves once `go` is on your `PATH`.

### Backend Virtual Environment Not Found
- Run `python scripts/quickstart.py --setup-only` to automatically regenerate `.venv` and install all required packages.

### "Backend Connection Required" / "Backend returned 401" After a Demo Sign-In
- The backend is rejecting the unsigned demo token. See [Local Demo Sign-In](#local-demo-sign-in).
- Start the app with one of the launchers, or set `ALLOW_INSECURE_DEV_AUTH=true` before running Uvicorn by hand.
- Check that your shell does not already export another value: `echo $ALLOW_INSECURE_DEV_AUTH` (or `$env:ALLOW_INSECURE_DEV_AUTH` in PowerShell), and that `ENVIRONMENT` is not `production`.

### Frontend API Proxy 502 / Connection Refused
- Confirm the backend is running at `http://127.0.0.1:8000`.
- Open `http://127.0.0.1:8000/api/game` in your browser to verify API health.
