# Runtime Feature Flags

Traitorous gates experimental or dark-launched capabilities behind **server-evaluated runtime feature flags** backed by environment variables. Unlike build-time `VITE_*` constants, runtime flags let operators turn features on or off in production immediately without rebuilding the Docker container, while enforcing hard `404 Not Found` guards on gated API endpoints.

## Contents

- [Design Principles & Why Runtime Env Flags](#design-principles--why-runtime-env-flags)
- [End-to-End Architecture & Request Flows](#end-to-end-architecture--request-flows)
- [Flag Registry](#flag-registry)
- [Boolean Parsing & Backend Enforcement](#boolean-parsing--backend-enforcement)
- [Frontend Lifecycle, Route Gating & Code Splitting](#frontend-lifecycle-route-gating--code-splitting)
- [Frutiger Aero Behind a Flag](#frutiger-aero-behind-a-flag)
- [Operations Runbook: Toggling Feature Flags](#operations-runbook-toggling-feature-flags)
- [Contributor Recipe: Adding a New Feature Flag](#contributor-recipe-adding-a-new-feature-flag)
- [Test Coverage & Related Docs](#test-coverage--related-docs)

---

## Design Principles & Why Runtime Env Flags

1. **Instant Production Toggles (No Image Rebuild)**: Because Cloud Run evaluates environment variables at container boot/revision update and `GET /api/features` responds with `Cache-Control: no-store`, flipping a flag updates both the FastAPI server and reloading browser clients without running Docker Buildx again.
2. **Authoritative Server Enforcement**: Hiding buttons in React alone leaves endpoints reachable by direct HTTP requests. Every gated backend router attaches a custom `APIRoute` guard that returns `404 Not Found` before Pydantic body validation or authentication runs.
3. **Fail-Closed by Default**: Unset, empty, false, or unrecognized environment variable values always resolve to `False` on the backend and `false` in the frontend's `DEFAULT_FEATURE_FLAGS` (including on network/HTTP/parse errors or before `/api/features` resolves).
4. **Dynamic Per-Call Evaluation**: [`backend/features.py`](../../backend/features.py) reads `os.getenv(...)` on each call instead of caching at module import time. That keeps `monkeypatch.setenv` reliable in `pytest` and preserves a clean migration seam: if Traitorous later backs flags with a Supabase table or external flag platform, only `backend/features.py` needs to change.
5. **Local Dev Ergonomics**: Local development and E2E launchers automatically default active in-development flags to `"true"` when unset in the shell, while honoring explicit shell overrides (e.g., `ENABLE_MAP_STUDIO=false`) so developers can test the production disabled state locally.

---

## End-to-End Architecture & Request Flows

```mermaid
flowchart LR
    Env["ENABLE_MAP_STUDIO env var<br/>(prod default: false,<br/>local dev scripts: true)"] --> Eval["backend/features.py<br/>is_map_studio_enabled()"]
    Eval --> ApiFeat["GET /api/features<br/>Cache-Control: no-store"]
    Eval --> Guard["_StudioFeatureRoute (APIRoute)<br/>on /api/studio/maps/*<br/>-> 404 before body/auth"]
    ApiFeat --> Hook["frontend/src/hooks/useFeatureFlags.ts<br/>fail-closed { mapStudio: false }"]
    Hook --> Shell["App.tsx + AppContent.tsx<br/>Hide Studio controls &<br/>React.lazy(MapStudioPage)"]
    Hook --> Route["useGameRoute.ts<br/>Hold /studio until ready;<br/>redirect to / when disabled"]
```

### Direct Deep-Link Lifecycle (`/studio` or `/studio/:mapId`)

```mermaid
sequenceDiagram
    participant Browser
    participant App as App.tsx / useGameRoute
    participant API as FastAPI (/api/features & /api/studio/maps)
    participant Chunk as Lazy MapStudioPage chunk

    Browser->>App: Load /studio or /studio/aegean_1
    Note over App: initialViewMode() starts in "lobby"<br/>followingRef holds URL, resolvingStudioRoute = true
    App->>API: GET /api/features (cache: "no-store")
    alt ENABLE_MAP_STUDIO is false / unset
        API-->>App: 200 { "map_studio": false }
        App->>Browser: Toast + history.replaceState("/") (stays in Lobby)
        Note over Chunk: MapStudioPage JS/CSS chunk never fetched
    else ENABLE_MAP_STUDIO is true
        API-->>App: 200 { "map_studio": true }
        App->>Chunk: Dynamic import() & mount MapStudioPage
        Chunk-->>Browser: Studio workspace rendered at /studio
    end
```

---

## Flag Registry

| Env Var | `GET /api/features` Field | Frontend Property (`FeatureFlags`) | Production Default | Local Dev Launcher Default | Gated Surface | Explicitly Not Gated |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `ENABLE_MAP_STUDIO` | `map_studio` | `mapStudio` | `false` | `true` (overridable via shell env) | `/studio` & `/studio/:mapId` routes, Lobby **Map Studio** button, Account menu **Map Creator Studio**, Sandbox **Back to Studio**, Host Game **Map Theater** selector, and all `/api/studio/maps/*` routes | Public `/api/maps/*` endpoints and bundled maps (including `europe_1901`) |
| `ENABLE_MAP_STUDIO` and, when hosted, a registered DMCA agent in `backend/copyright_agent.json` | `map_art_uploads` | `mapArtUploads` | `false` (no agent registered) | `true` | `POST /api/studio/maps/{map_id}/assets` (`403` when off) and Studio's art, `defs.svg` and flag upload controls, including the flag designer | The rest of Studio |
| `ENABLE_AERO_THEME` | `aero_theme` | `aeroTheme` | `false` | `true` (overridable via shell env) | The **Frutiger Aero** choice in Display Settings, and drawing the app, pieces and maps in it (see [Frutiger Aero Behind a Flag](#frutiger-aero-behind-a-flag)) | The saved choice, which is kept; the Pearl map look's files under `/api/maps/*` |

---

## Boolean Parsing & Backend Enforcement

### Parsing Rules (`backend/features.py`)

`parse_bool_env(name: str, *, default: bool = False) -> bool` normalizes `os.getenv(name)` with `.strip().lower()`:
- **Truthy values**: `"1"`, `"true"`, `"yes"`, `"on"` → `True`
- **Falsy values**: `"0"`, `"false"`, `"no"`, `"off"` → `False`
- **Unset / blank**: `None` or whitespace → `default` (`False`)
- **Unrecognized string**: Logs a warning (`diplomacy.features`) and fails closed to `default` (`False`).

### Endpoint Exposure (`backend/api/features.py`)

- `GET /api/features` returns `FeatureFlags` (`{"map_studio": bool, "map_art_uploads": bool, "aero_theme": bool, "copyright_agent": CopyrightAgent | null}`) with `Cache-Control: no-store`. `copyright_agent` is not a flag: it is the public DMCA agent the Terms of Service names, read from `backend/copyright_agent.json`.

### Art Uploads Need a DMCA Agent When Hosted

`is_map_art_upload_enabled()` returns `True` only when Studio is on **and** either the process is not hosted (`runtime_mode.is_hosted()`) or `get_copyright_agent()` finds a complete agent. Uploaded images are the content most likely to infringe, and their §512 safe harbor needs a registered agent named on the site. No agent is registered, so production Studio works without art uploads: `POST /api/studio/maps/{map_id}/assets` answers `403` and Studio hides the upload controls. See [Terms of Service](../features/terms-of-service.md#art-uploads-and-the-dmca-agent).
- Registered in [`backend/main.py`](../../backend/main.py) inside the `saved_sandbox_guard` HTTP router loop so it obeys the route-guard invariant enforced by `test_every_api_route_is_behind_the_saved_sandbox_guard` in [`backend/tests/integration/security/test_match_guards.py`](../../backend/tests/integration/security/test_match_guards.py) while remaining accessible to unauthenticated visitors.

### Pre-Validation Route Guard (`backend/api/studio.py`)

[`backend/api/studio.py`](../../backend/api/studio.py) configures `router = APIRouter(..., route_class=_StudioFeatureRoute)`. `_StudioFeatureRoute.get_route_handler()` wraps FastAPI's route handler **before** request body parsing, Pydantic model validation, and `Depends(get_current_user)` authentication run:

- When `is_map_studio_enabled()` is `False`, **every** request to `/api/studio/maps/*` (including authenticated requests and malformed `POST`/`PUT` JSON payloads) immediately raises `HTTPException(status_code=404, detail="Not Found")` instead of leaking `401`, `403`, or `422`.

---

## Frontend Lifecycle, Route Gating & Code Splitting

1. **Client Fetch (`frontend/src/lib/featureFlags.ts`)**: `fetchFeatureFlags()` calls `fetch(apiUrl('/features'), { cache: 'no-store' })` and checks `data?.map_studio === true` strictly. Any non-2xx response, malformed JSON, non-boolean field, or network failure resolves to `DEFAULT_FEATURE_FLAGS` (`{ mapStudio: false }`).
2. **Mount Hook (`frontend/src/hooks/useFeatureFlags.ts`)**: `useFeatureFlags()` starts at `{ flags: { mapStudio: false }, ready: false }`, fetches once on mount with unmount cancellation, and flips `ready: true` once settled. No Studio UI elements flicker while flags are loading.
3. **Deep-Link & History Routing (`frontend/src/utils/gameRoute.ts`, `frontend/src/hooks/useGameRoute.ts`, `frontend/src/hooks/useStudioNavigation.ts`)**:
   - `initialViewMode()` starts `/studio` and `/studio/:mapId` loads safely in `'lobby'` rather than eagerly entering `'studio'`.
   - `useGameRoute` holds `followingRef = true` for initial `studio` routes and exposes `resolvingStudioRoute: initialRoute.kind === 'studio' && !featuresReady` so [`App.tsx`](../../frontend/src/App.tsx) shows `<LoadingScreen />` only when resolving a direct `/studio` deep-link (zero added latency for `/`, `/game/:id`, `/profile`, or `/settings`).
   - Once `featuresReady` is `true`: if `mapStudioEnabled` is `true`, `openStudio(mapId)` enters Studio and preserves the URL; if `false`, `useGameRoute` shows the toast `"Map Creator Studio is not enabled on this server."` and replaces the URL with `/` via `replaceState`.
   - Browser Back/Forward (`popstate`) to `/studio` while disabled leaves any active board back to the lobby, shows the same toast, and replaces the address with `/`.
   - `useStudioNavigation` also enforces `enabled` in `openStudio()` and `handleReturnToStudio()`.
4. **Zero-Cost Bundle Splitting (`frontend/src/components/AppContent.tsx`)**:
   - `MapStudioPage` (along with the procedural border engines, terrain brush, and Studio inspectors) is imported via `React.lazy` inside `<Suspense fallback={<LoadingScreen />}>` and rendered only when `viewMode === 'studio' && mapStudioEnabled`.
   - Vite emits `MapStudioPage` as separate JS and CSS chunks that are never downloaded by players while `ENABLE_MAP_STUDIO` is disabled.

### Frutiger Aero Behind a Flag

A theme is drawn only in the browser, so `ENABLE_AERO_THEME` has no endpoint to guard and no `404`. [`frontend/src/utils/themeFlags.ts`](../../frontend/src/utils/themeFlags.ts) is the only place that decides what the flag means:

- `availableThemes(aeroTheme)` lists the themes Display Settings offers.
- `shownTheme(saved, aeroTheme)` is the theme drawn for a saved choice: 1901, the default, in place of a saved Aero while the flag is off. `useDisplayPrefs(aeroTheme)` applies it, so `<html data-theme>`, the pieces and the map look all follow. It never writes to `localStorage`, so a player's saved Aero comes back when the flag is turned on.
- Until `/api/features` answers, the flag counts as off. With the flag on, a player on Aero sees 1901 for that moment on each load.

---

## Operations Runbook: Toggling Feature Flags

> [!NOTE]
> In production, Studio's art uploads stay off even with `ENABLE_MAP_STUDIO=true` until `backend/copyright_agent.json` names a registered DMCA agent. See [Art uploads and the DMCA agent](../features/terms-of-service.md#art-uploads-and-the-dmca-agent).

The steps below use `ENABLE_MAP_STUDIO`. `ENABLE_AERO_THEME` (Terraform: `enable_aero_theme`) is wired the same way everywhere; swap in its name.

### 1. Google Cloud Run (Instant, No Docker Rebuild)

```bash
# Enable Map Creator Studio in production
gcloud run services update traitorous \
  --region us-central1 \
  --update-env-vars ENABLE_MAP_STUDIO=true

# Disable Map Creator Studio in production
gcloud run services update traitorous \
  --region us-central1 \
  --update-env-vars ENABLE_MAP_STUDIO=false
```

*(Alternatively, edit `ENABLE_MAP_STUDIO` in GCP Console → **Cloud Run** → `traitorous` → **Edit & deploy new revision** → **Variables & Secrets**.)*

### 2. GitHub Actions CI/CD (`.github/workflows/ci.yml`)

1. Open GitHub repository **Settings → Secrets and variables → Actions → Variables** (not Secrets).
2. Add or edit `ENABLE_MAP_STUDIO` (`true` or `false`).
3. If `vars.ENABLE_MAP_STUDIO` is unset/empty, CI omits `ENABLE_MAP_STUDIO` from `--update-env-vars` so any value set directly on the Cloud Run service is preserved across deployments.

### 3. Terraform IaC (`terraform/`)

Set `enable_map_studio` in `terraform/terraform.tfvars` (defaults to `false` in [`terraform/variables.tf`](../../terraform/variables.tf) and wired in [`terraform/main.tf`](../../terraform/main.tf)):

```hcl
enable_map_studio = true
```

> [!IMPORTANT]
> Terraform manages the full container `env` block in [`terraform/main.tf`](../../terraform/main.tf). Running `terraform apply` resets any manual Cloud Run console/CLI override back to `var.enable_map_studio`, so keep `terraform.tfvars` aligned before applying.

### 4. Local Development & E2E (`scripts/dev.*`, `scripts/quickstart.py`, `scripts/e2e_runner.py`)

Local launchers (`quickstart.py`, `dev.ps1` including `-SeparateWindows` and `-Full`, `dev.sh`, and `e2e_runner.py`) set `ENABLE_MAP_STUDIO=true` and `ENABLE_AERO_THEME=true` only if each is not already defined in your shell. Override it in your shell to test the disabled state locally:

```powershell
# PowerShell
$env:ENABLE_MAP_STUDIO = "false"; .\scripts\dev.ps1
```

```bash
# Bash / macOS / Linux
ENABLE_MAP_STUDIO=false ./scripts/dev.sh
```

---

## Contributor Recipe: Adding a New Feature Flag

1. **Backend registry (`backend/features.py`)**: Add the boolean field to `FeatureFlags` and an `is_<feature>_enabled()` helper calling `parse_bool_env("ENABLE_<FEATURE>", default=False)`.
2. **Backend route enforcement**: Attach an `APIRoute` subclass (like `_StudioFeatureRoute` in `backend/api/studio.py`) or endpoint guard that raises `404 Not Found` before body parsing/auth when the helper returns `False`.
3. **Frontend client & hook (`frontend/src/lib/featureFlags.ts`, `frontend/src/hooks/useFeatureFlags.ts`)**: Add the camelCase property to `FeatureFlags` and `DEFAULT_FEATURE_FLAGS` (`false`), and parse `data?.<snake_field> === true` strictly.
4. **UI, routing & lazy loading**: Gate entry points in React, guard deep-links/history in `useGameRoute.ts` (avoid mounting heavy views in `initialViewMode()`), and code-split large feature views with `React.lazy`.
5. **Local launchers & infra**: Decide whether local dev (`quickstart.py`, `dev.ps1`, `e2e_runner.py`) should default it on; wire the variable through `terraform/variables.tf`, `terraform/main.tf`, `terraform/terraform.tfvars.example`, and `.github/workflows/ci.yml` with a `false` production default.
6. **Tests & docs**: Add backend integration tests verifying `GET /api/features` and `404` enforcement across all disabled values, frontend unit tests for fail-closed parsing/routing, and register the flag in the [Flag Registry](#flag-registry) above.

---

## Test Coverage & Related Docs

- **Backend Integration Tests**: [`backend/tests/integration/api/test_feature_flags.py`](../../backend/tests/integration/api/test_feature_flags.py) (covers `GET /api/features` `no-store` header, all 10 `/api/studio/maps/*` endpoints returning `404` across unset/false/invalid values, truthy variants, and `/api/maps` availability), [`backend/tests/integration/api/test_studio_maps.py`](../../backend/tests/integration/api/test_studio_maps.py), and [`backend/tests/integration/security/test_match_guards.py`](../../backend/tests/integration/security/test_match_guards.py).
- **Frontend Unit Tests**: [`frontend/src/lib/featureFlags.test.ts`](../../frontend/src/lib/featureFlags.test.ts), [`frontend/src/hooks/useFeatureFlags.test.ts`](../../frontend/src/hooks/useFeatureFlags.test.ts), and [`frontend/src/hooks/useGameRoute.test.ts`](../../frontend/src/hooks/useGameRoute.test.ts).
- **Playwright E2E**: [`frontend/e2e/map_studio.spec.ts`](../../frontend/e2e/map_studio.spec.ts) (via `uv run python scripts/e2e_runner.py run map_studio`).
- **Related Docs**:
  - [Runtime & Infrastructure Model](runtime-and-infrastructure.md)
  - [Google Cloud Serverless Deployment Blueprint](../guides/google-cloud-deployment.md)
  - [Backend REST API Reference](../backend/api-reference.md)
  - [Frontend State Management & Routing](../frontend/state-management.md)
  - [Custom Map Packs & Map Studio Guide](../guides/custom-maps.md)
