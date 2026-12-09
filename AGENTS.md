# AGENTS.md — Agent & Contributor Operational Guide

Welcome to **Traitorous**. This document serves as the primary operational blueprint, architectural reference, and coding standard for AI coding agents and human contributors working within this repository.

> **Agent entry points**: this file is the single source of truth. Project skills live only in `.agents/skills/<name>/SKILL.md`; never copy one elsewhere. Claude Code reads this file itself, so there is no `CLAUDE.md`; don't add one. Claude Code finds project skills in `.claude/skills/`, so `scripts/link_skills.py` makes that a git-ignored link to `.agents/skills/` (a junction on Windows, a symlink elsewhere), run by the `SessionStart` hook in `.claude/settings.json` and the dev launchers. The first session in a fresh checkout can start before the link exists: if a skill from the table in section 5.7 is missing from your skill list, read its `SKILL.md` yourself. Agents that don't discover skills use that table too. When you add or remove a skill, update it; `backend/tests/unit/test_agent_docs.py` fails if it drifts.

---

## 1. Quick Reference Commands

### Running Locally
- **Tier 1 — Quick Local (default, no Docker; in-memory state + disk map store `backend/.local_maps/` + demo sign-in)**:
  ```powershell
  .\scripts\dev.ps1
  # Or run in separate terminal windows:
  .\scripts\dev.ps1 -SeparateWindows
  ```
  ```bash
  python scripts/quickstart.py
  # Flags: --no-open, --backend-only, --frontend-only, --setup-only, --test
  ./scripts/dev.sh
  ```
- **Tier 2 — Full Offline Local (Docker + Supabase CLI: Postgres 15, PostgREST, GoTrue Auth, Storage, Studio `54323`, Mailpit `54324`)**:
  ```powershell
  .\scripts\dev.ps1 -Full          # Add -ResetDb to wipe & replay migrations, -StopFull to stop containers
  ```
  ```bash
  ./scripts/dev.sh --full           # Or: python scripts/quickstart.py --full [--reset-db] [--stop-full]
  ```
  *(Seeds bundled maps and `dev@traitorous.local` / `traitorous1901` automatically; see [Full Offline Local](docs/guides/development.md#tier-2-full-offline-local-docker--supabase).)*

### Backend Commands (`backend/`)
- **Virtual Environment & Dependencies** (uv; `pyproject.toml` + `uv.lock` at the repo root, venv in `.venv/`):
  ```bash
  uv sync            # runtime + dev group (pytest, ruff); add --no-dev for runtime only
  uv add <pkg>       # add a runtime dependency (use --dev for tooling); commit pyproject.toml and uv.lock
  uv run pytest backend/ -v   # run any tool inside the venv without activating it
  ```
- **Linting & Formatting (Ruff)**:
  ```bash
  ruff check backend/
  ruff format --check backend/ # Or: ruff format backend/
  ```
- **Run FastAPI Dev Server**:
  ```bash
  uvicorn main:app --reload --host 127.0.0.1 --port 8000
  ```
  *(Set `ALLOW_INSECURE_DEV_AUTH=true` first to use a local demo sign-in (and `ENVIRONMENT=development` to seed the dev games). The launchers do this for you. See [Local Demo Sign-In](docs/guides/development.md#local-demo-sign-in).)*
- **Execute Test Suite**:
  ```bash
  python -m pytest backend/ -v
  ```
  *(Runs every `test_*.py` under `backend/tests/`. `unit/` mirrors the packages and `integration/` drives the app; see [Running Backend Tests](docs/backend/README.md#running-backend-tests).)*

### Frontend Commands (`frontend/`)
- **Install Dependencies**:
  ```bash
  cd frontend
  npm install
  ```
- **Linting & Formatting (Biome)**:
  ```bash
  npm run lint
  npm run format:check # Or: npm run format
  ```
- **Type Checking**:
  ```bash
  npm run typecheck # Or: npx tsc --noEmit
  ```
- **Run Vite Dev Server** (`http://localhost:5173` with proxy `/api` -> `:8000`):
  ```bash
  npm run dev
  ```
- **Unit Testing (Vitest)**:
  ```bash
  npm test
  ```
- **Production Build**:
  ```bash
  npm run build
  ```

### Fullstack Linting & Formatting Scripts (`scripts/`)
- **Run Linters & Typecheck**:
  ```bash
  ./scripts/lint.sh
  # Windows: .\scripts\lint.ps1
  ```
- **Format Code Verification / Application**:
  ```bash
  ./scripts/format.sh --check # Verify formatting
  ./scripts/format.sh         # Apply formatting
  # Windows: .\scripts\format.ps1 [-Check]
  ```

### LLM-Driven Interactive E2E Verification (`scripts/e2e_runner.py`)
- **Prerequisites**: System Google Chrome (`channel: 'chrome'` by default; set `PLAYWRIGHT_CHANNEL=none` or `chromium` to use bundled Chromium after `npx playwright install chromium`).
- **List All Scenarios**:
  ```bash
  python scripts/e2e_runner.py list
  ```
- **Run Specific Scenario** (names come from `list`, e.g. `movement`, `sandbox`, `blunder`, `retreats`, `builds`, `mobile`):
  ```bash
  python scripts/e2e_runner.py run movement
  # Or run in a visible browser window:
  python scripts/e2e_runner.py run movement --headed
  ```
- **Execute Full E2E Scenario Suite** (only for broad changes; prefer one scenario):
  ```bash
  python scripts/e2e_runner.py run --all
  ```
  *(Captures step screenshots in `artifacts/e2e/<scenario>/` and logs console/page telemetry for multimodal inspection)*

### Cloud Run & Infrastructure (`terraform/`, `.github/workflows/ci.yml`)
- **Automated Scale-to-Zero Deploy**: Pushes to `main` (or manual `workflow_dispatch`) deploy via `.github/workflows/ci.yml`.
- **Terraform IaC**:
  ```bash
  cd terraform
  terraform init
  terraform plan -var="project_id=<gcp-project-id>"
  terraform apply -var="project_id=<gcp-project-id>"
  ```
- **Sync Cloud Logging Metrics & Monitoring Dashboards**:
  ```bash
  python scripts/sync_gcp_monitoring.py --project "<gcp-project-id>" --dry-run
  python scripts/sync_gcp_monitoring.py --project "<gcp-project-id>"
  ```
- **Inspect Live Endpoint Telemetry (`gcloud logging read`)**:
  ```bash
  gcloud logging read 'resource.type="cloud_run_revision" AND resource.labels.service_name="traitorous" AND jsonPayload.event_type="api_request"' --project="<gcp-project-id>" --limit=20 --format="table(timestamp,jsonPayload.route_key,jsonPayload.status_code,jsonPayload.latency_ms)"
  ```

---

## 2. Architecture & Tech Stack

```
                                  BROWSER CLIENT
         React 19 + TypeScript + Vite + Lucide React + Supabase Auth
                                       │
                         REST JSON API (Proxied /api)
                                       ▼
                                 FASTAPI APP
                    Pydantic v2 Models + In-Memory Store
                   (Optional Cloud Run scale-to-zero container)
                         │                          │
                         ▼                          ▼
               ADJUDICATION ENGINE          VALIDATION ENGINE
             python 'diplomacy' lib         blunder & legality
         (Movement, Retreats, Builds)       diagnostic issues
                         │                          │
                         └──────────────┬───────────┘
                                        ▼
                               MAP TOPOLOGY GRAPH
                           76 Provinces, Coasts, SCs
```

| Layer | Technologies | Purpose |
| :--- | :--- | :--- |
| **Backend Engine** | Python 3.11+, FastAPI, Pydantic v2, `diplomacy>=1.1.2`, Uvicorn | Authoritative state, official DATC adjudication, blunder diagnostics |
| **Frontend UI** | React 19, TypeScript, Vite, Lucide React, Vitest | GPU-accelerated SVG cartography, interactive tactical HUD, sandboxing |
| **Auth & Database** | Supabase Auth, PostgreSQL, Row-Level Security (RLS) | Optional multi-user authentication, social OAuth, profiles |
| **Deployment / IaC** | Docker, Google Cloud Run, Google Cloud Build, Terraform | Unified single-container deployment, scale-to-zero ($0 idle cost) |

---

## 3. Architecture Blueprint & Package Boundaries

Rather than maintaining a brittle, exhaustive file list that rots as features are added, this section defines the authoritative package boundaries, directory responsibilities, and structural invariants.

### Backend Packages (`backend/`)
- **Application Assembler (`backend/main.py`)**: Root FastAPI application initialization, CORS configuration, security headers, lifespan hooks, and router inclusion.
  - **Invariant**: `main.py` is an assembler (< 350 lines); never add route handlers (`@app.get`, `@app.post`) directly here, and never re-export names from it. Tests import and patch a name in the module that owns it (`storage.supabase.<fn>` for every Supabase call).
- **API Routers (`backend/api/`)**: Domain-partitioned FastAPI routers. Every HTTP endpoint and WebSocket connection belongs in its domain router:
  - `account.py`: Account management: public display name updates (synced to active games), the portrait, and self-service account deletion (`DELETE /api/account`, carried out by `services/account_deletion.py`).
  - `features.py`: Runtime feature flag endpoint (`GET /api/features`, backed by `backend/features.py` env vars such as `ENABLE_MAP_STUDIO`).
  - `games.py`: Match lifecycle: lobby list, creation, loading, deletion, saving a sandbox to an account, and the lobby's New Sandbox (a fresh board filed by `saved_sandbox_helpers.py`).
  - `lobby.py`: The lobby browser (`/api/games/browse`, paged and filtered public matches) and the caller's own games (`/api/games/mine`). Included before `games.py` so those paths are not read as a game id.
  - `maps.py`: Read-only 4-layer Map Pack resource endpoints (`/api/maps`, `/api/maps/{map_id}`, `/nodes`, `/geometry`, `/style`, `/openings`, `/art/{asset_path}`).
  - `studio.py`: Map & Nation Creator Studio API (`/api/studio/maps/*`, gated by `ENABLE_MAP_STUDIO`): draft/publish CRUD, SVG/raster asset uploads (`security/map_assets.py`), DATC map validation (`services/map_validator.py`), and live sandbox playtest launch.
  - `seats.py`: Seat claiming (join), leaving, surrender, and picking the active power.
  - `waiting_room.py`: The host's controls before a match starts: `start` (out of the waiting room, once `GameRules.start_unlock` is met) and `remove-player` (its rules in `services/waiting_room.py`).
  - `draws.py`: Draws: proposing, accepting and declining a unanimous draw shared by every power still in the game (rules in `engine/draws.py`).
  - `orders.py`: Move/retreat/build order submission, atomic batch updates, and order confirmation.
  - `turns.py`: Finalization, turn adjudication, phase timer voting, and extension and (long-term) pause requests.
  - `sandbox.py`: Sandbox sessions, speculative simulation, and scenario loading.
  - `solo_sandbox_helpers.py`: Helpers for creating, exporting, resuming, and cleaning up draft `solo_` sandboxes (Studio playtest), and `collect_export_history` for saved copies.
  - `admin.py`: Creator/admin turn controls (status, rollback, set-turn, acknowledge, test seeding).
  - `admin_timer.py`: Creator/admin overrides of the phase clock (`/api/admin/timer/*?game_id=`: pause, resume, deadline, stop, clock lengths), each logged for players to acknowledge.
  - `admin_units.py`: Creator/admin Direct-Edit board commit (`board-edit`: units, ownership and orders in one batch with optimistic concurrency).
  - `admin_utils.py`: Admin audit log recording (`AdminActionLogEntry`), consolidated `"Admin"` phase snapshots in `GAME_HISTORY`, and before/after diff order generation.
  - `history.py`: Read-only turn history for the turn selector (resolved phases and their records).
  - `internal.py`: Secret-authenticated maintenance endpoint (`POST /api/internal/tick-deadlines`) invoked by Supabase `pg_cron` + `pg_net` to adjudicate overdue offline matches.
  - `press.py`: Press (chat): reading a seat's press and sending public and private thread messages, signed or anonymous (a signed private one may carry suggested moves).
  - `stats.py`: The public Statistics page (`GET /api/stats/global`): numbers across every finished match from stored game records, cached per map until `RESULTS_GENERATION` changes, stale-on-503.
  - `search.py`: Global search (`GET /api/search`) across Games, Users, and extensible Maps with strict private-game and invite-code filtering.
  - `users.py`: Public and self user profiles (`GET /api/users/me/profile`, `GET /api/users/{username}/profile`) with career stats, shared games, and paginated historical games.
  - `websocket.py`: Live turn synchronization and WebSocket subscriptions.
- **Domain Models (`backend/domain/`)**: Authoritative Pydantic v2 schemas: `board.py` (powers, provinces, units), `orders.py` (orders and adjudication results), `issues.py` (validation issues), `game_state.py` (`GameState`, `UnitMoveOptions`, clock, history, seats), `ids.py` (`DEFAULT_MAP_ID` and the deleted-account seat id), `game_rules.py` (`GameRules`, the options a host picks for a match), `map_pack.py` (4-layer Map Pack manifest/nodes/geometry/style/openings DTOs), `press.py` (the stored `PressMessage` and the `PressMessageView` a player is sent), `stats.py` (`PowerStats`, `SCTimelinePoint`, `CampaignAward`, `CampaignStatsResponse`), `search.py` (`SearchGameHit`, `SearchUserHit`, `SearchMapHit`, `GlobalSearchResponse`), `global_stats.py` (`GlobalSums`, the SQL function's raw sums, and `GlobalStatsResponse`, the Statistics page), `profile.py` (`CareerStats`, `SharedGameEntry`, `HistoricalGameEntry`, `UserProfileResponse`), and `requests.py` (request/response DTOs and WebSocket messages).
- **Core Rules Engine (`backend/engine/`)**: Pure adjudication (`adjudicator/`, one module per phase), DATC/rulebook validation (`validator/`, one module per phase or concern), authoritative unit reachability (`reachability/`: direct moves, active/potential convoy chains, simple-path sea routing, fleet convoy options, and valid supports), map topology (`topology/`: `provinces.py` loader and `registry.py` cache backed by `map_store`, `graph.py` movement rules), map pack graph and naming checks (`map_graph_validator.py`, `map_keywords.py`), whether a game is over (`game_over.py`: a winner or an agreed draw), unanimous draws (`draws.py`), the Setup turn of a game whose players pick their starting forces (`setup_turn.py`), phase timer (`phase_timer.py`), the public Statistics page's sums and shaping (`global_stats.py`: `sum_records`, `shape_global_stats`, the 3-game floor and 300-game openings gate), campaign statistics (`stats.py`, its awards in `stats_awards.py`, the `stats_extras.py` collector that gathers openings and province heat in the same pass, `openings_index.py` naming the book opening played, and `game_record.py` building the ledger and a finished game's record), and order helpers (`order_utils.py`: default orders, build slots, civil disorder, the preview, and `get_required_finalizing_powers`, which takes the game's summary as an argument).
  - **Invariant**: `engine/` is pure rules. It imports nothing from `api`, `services`, `ws`, `security`, `scenarios` or FastAPI, and from `storage` only the read-only map pack port `storage.map_store`, which in turn imports no engine code. Anything that reads the store, broadcasts, or raises `HTTPException` belongs in `services/`. `backend/tests/unit/test_layering.py` enforces this and the rest of the import directions (`domain` <- `engine` <- `storage` / `security` / `ws` / `scenarios` <- `services` <- `api`), counting imports inside functions too.
- **Application Services (`backend/services/`)**: Orchestration that joins the rules engine to state, sockets and asset checks: turn lifecycle (`turn_service.py`: `publish_game_state`, `execute_adjudication`, `tick_timer`), whether a match is waiting on anyone (`readiness.py`: `everyone_is_ready`), what a vacated power's board does (`seat_vacancy.py`, shared by leaving and account deletion), deleting an account (`account_deletion.py`), order and turn request guards that answer with HTTP errors (`order_guards.py` and, for draws, `draw_guards.py`: `validate_order_references`, `validate_order_lengths`, `validate_order_phase`, `validate_build_slot`, `reject_stale_turn`, `reject_if_game_over`, `reject_if_surrendered`), the waiting room's rules (`waiting_room.py`: who may start, the removal block, the host role passing on), a new match from the host's choices (`game_setup.py`: `check_new_game` refuses what the map cannot hold, `new_game_state` builds the board and records the rules, and `prepare_starting_board` applies the board-changing rules again on a scenario reset), global search (`search_service.py`), profile career stats (`profile_service.py`), and full Map Pack validation for Studio and `scripts/map_cli.py` (`map_validator.py`), press content checks (`moderation.py`: links refused, and the OpenAI Moderation API when `OPENAI_API_KEY` is set), and checking a press move suggestion (`press_suggestions.py`). Routers call these; nothing below `services/` imports them.
- **Persistence Layer (`backend/storage/`)**: Authoritative in-memory state store (`store.py`), Map Pack resource loader (`map_store.py`, reading `maps/<map_id>/` via `MapStore` protocol), centralized UUID-based profile resolution (`profiles.py`), which games the lobby lists (`lobby.py`), press and its own Supabase tables (`press.py`: `press_threads`, `press_thread_members`, `press_messages`), per-seat press read marks (`press_cursors.py`), resolved phase history in `public.game_phases` with lazy loading (`phases.py`), a finished game's stats record and its write queue (`game_results.py`), the War Ledger served to players (`completed_stats.py`), Supabase PostgREST client (`supabase.py`), and JSONB stripping/row-decoding codec (`supabase_codec.py`).
- **Security & Authorization (`backend/security/`)**: JWT verification and auth dependencies (`auth.py`), viewer state secrecy sanitization (`secrecy.py`), the one "is this caller the creator" check (`creator.py`, `is_creator`: strictly by `creator_id` UUID), who may read a press message and see its author (`press.py`), and a private match's passcode check with its wrong-guess limit (`passcode.py`).
- **Scenarios & Presets (`backend/scenarios/`)**: Scenario definitions and match presets (`presets.py`).
- **Real-Time WebSockets (`backend/ws/`)**: Thread-safe WebSocket connection manager and broadcast dispatch (`connection_manager.py`).
- **Telemetry (`backend/telemetry.py`)**: Zero-dependency structured JSON emitter and pure ASGI `/api/*` timing middleware (`TelemetryMiddleware`, normalizing parameterized FastAPI route templates) feeding Cloud Logging log-based metrics provisioned in `terraform/monitoring.tf` and `terraform/dashboards.tf`.
- **Runtime Mode (`backend/runtime_mode.py`)**: The one place that decides local development versus hosted (`is_hosted`, `is_local_dev`, `guest_seats_allowed`). Everything local-only asks it, and hosted always wins.
- **Runtime Feature Flags (`backend/features.py`)**: Fail-closed environment flag helpers (`is_map_studio_enabled()`, `is_map_art_upload_enabled()`, `get_feature_flags()`) gating experimental features like Map Creator Studio, and the registered DMCA agent read from `backend/copyright_agent.json` (`get_copyright_agent()`).
- **Test Harness (`backend/tests/`)**: `unit/` tests one module at a time and mirrors the package it covers (`tests/unit/engine/adjudicator/test_movement.py`); `integration/` drives the app through HTTP and the game socket (`tests/integration/api/`). Every test file passes on its own.

### Frontend Packages (`frontend/src/`)
- **State Coordinator (`App.tsx`)**: Root state container and view mode switcher (Lobby, Game, Sandbox, Profile, Settings, Statistics, Privacy, Terms). It calls the App state hooks and hands their values to `AppHeader`, `LobbyView`, `UserProfilePage` or `GameWorkspace`, and `AppModals` (`AppStatusScreens.tsx` holds the loading and error screens).
- **Components (`components/`)**:
  - Top-level feature views (`GameMap.tsx`, `MacroSidebar.tsx`, `ToolsSidebar.tsx`, `LobbyView.tsx`, `MapPiece.tsx`, `studio/MapStudioPage.tsx`), app-shell coordinators (`AppHeader.tsx`, `AppContent.tsx`, `GameWorkspace.tsx`, `AppModals.tsx`), and shared sidebar tests (`sidebars.test.ts`).
  - Feature and UI subdirectories (`header/`, `ui/`, `map/`, `macro/`, `lobby/`, `newGame/`, `waitingRoom/`, `search/`, `profile/`, `admin/`, `auth/`, `game/`, `tools/`, `pieces/`, `modal/`) decomposing views into focused, single-responsibility subcomponents (e.g. SVG layers, card items, tab views, domain modals). `search/` holds `SearchCommandModal`, `SearchGameCard`, `SearchUserCard`, and `search/hooks/useGlobalSearch.ts`. `profile/` holds `UserProfilePage`, `ProfileHeader`, `CareerStatsGrid`, `ProfileGameHistory`, `InviteToGameModal`, and `profile/hooks/useUserProfile.ts`. `header/` holds `TopHeader`, `CompactTopBar`, `AccountDropdownMenu`, `GameSettingsMenu`, `DisplaySettingsMenu` (with `BoardAppearanceSettings` and its `PiecePreviewCard`), `TurnChronicle`, and `VersionBadge`. `ui/` holds shared primitives (`Button`, `ToggleButton`, `Card`, `TextInput`, `BottomSheet`, `CollapsibleSection`, `BrandEmblem`, `PowerFlag`, `IconSelectDropdown`, `PowerFlagDropdown`, `SegmentedControl`, `CountBadge`, `StatusBadge`, `Spinner`, `FormField.module.css`, `Scrollbars.module.css`, `SidebarChrome.module.css`). A feature's own hooks sit in its folder (`map/hooks/`: `useGameMap` wires `usePieceGeometry`, `useMapCamera`, `useMapGestures`, `useMapSelection`, `useMapInteraction`, `useOrderOverlay`, `useBuildHomes`, `useTouchHitRadius` and `useUnitMenuPlacement`), the menus over the map in `map/hud/`, the wooden desk under it and the frame over it, painted once into images, in `map/desk/`, and the SVG layers in `map/layers/` (order arrows in `map/layers/orders/`). `macro/` holds the order panel's pieces: `MacroSheet.tsx` and `SheetPowerSwitcher.tsx` (the slim phone sheet peek; sandboxes and Hypothetical Mode use `HypotheticalSidebar.tsx` instead, every power's units grouped by nation with Resolve Phase, on the panel and in the sheet), `PowerHeader.tsx` (status badge, phase context, history lock bar and the header row), `HistoryPeekSelection.tsx` (selected past-turn order summary in the lowered phone sheet peek), `UnitOrderList.tsx` (build slots and a `UnitMacroCard` per unit), `UnitMacroCard.tsx` (the card's frame and diagnostics, drawing `UnitCardCompactRow.tsx` or `UnitCardDetail.tsx`) with `OrderTypeTabs.tsx` and `OrderParameterControls.tsx` (which picks `controls/RetreatControls`, `MoveControls`, `SupportControls` or `ConvoyControls`), `OrderFooter.tsx` (`ClearAllButton`, `MultiplayerConsensusCard`, and primary turn buttons), `OpeningsList.tsx` and `useOpeningsPanel.ts` (the Spring 1901 Openings button and the book openings shown in place of the unit cards), `AdminDirectEditSidebar.tsx`, `AdminTurnClockSidebar.tsx`, `CollapsedRail.tsx`, `SpectatorBar.tsx` (the Watching bar over a spectator's read-only unit list: a flag per power, Claim and Leave), `useCompactOrders.ts` (the Compact/Detailed preference), and `useSheetSelection.ts` (the phone sheet's highlight and scroll-to-card effects). `MacroSidebar.tsx` computes the phase flags and the two memos, then arranges them for the panel or `MacroSheet`; its prop types are in `macroSidebarProps.ts` and its scroll-to-selected-card effect is `usePanelCardScroll.ts`. `lobby/` holds `LobbyView`'s pieces: for a player with games, `FeaturedGameHero.tsx` (the board of the game that most needs them, picked and worded by `utils/heroGame.ts`) and `OtherGamesStrip.tsx`, both drawing `MiniMap.tsx` from the summary's `board` and keeping Leave behind `GameActionsMenu.tsx`; otherwise `LobbyHero.tsx` (kept above the fold on phones too) and `MyGamesSection.tsx` (the guest's sign-in box and the no-games hint); then `GameBrowser.tsx` (the public games from `GET /api/games/browse`, paged and filtered: collapsible-on-phone `GameBrowserFilters.tsx`, `GameBrowserRow.tsx` with its seat strip and the seats claimed from an opened row, and `GameBrowserPager.tsx`, its page and filters in `lobby/hooks/useLobbyBrowse.ts`), `LobbyActionRow.tsx` (the Host game button, which opens the `/new` page, and Join with code), the Join form (`JoinWithCodeCard.tsx`, with `PowerPicker.tsx`, which the new game page shares), which opens in `LobbyFormDialog.tsx` with its state and submit handler in `lobby/hooks/useJoinWithCodeForm.ts`; `LobbyView.tsx` keeps whether the Join dialog is open and the handler that resumes a player's own game, and hands the sections flat props. `admin/` holds `AdminSettingsMenu.tsx`, `TurnControlTab.tsx` and `PhaseClockSection.tsx` (the host's Turn Clock card, with the Clock Lengths card, live or long-term, in `ClockLengthsSection.tsx`, `DurationPicker.tsx` for every length and `WholeNumberInput.tsx`, calls in `admin/hooks/usePhaseClockAdmin.ts`), both rendered inside `AdminTurnClockSidebar.tsx`, and `AdminActionWarningModal.tsx`. `auth/` holds `AuthModal.tsx` and `AccountModal.tsx`. `game/` holds `PhaseTimerWidget.tsx` and match-lifecycle modals (`SurrenderModal.tsx`, `GameOverModal.tsx`, `SanityCheckModal.tsx`). `newGame/` holds the new game page at `/new` (`NewGamePage.tsx`): a card per group of choices in `sections/` (`BasicsSection`, `PaceSection` (the pace, held by `utils/gamePace.ts`), `PlayersSection`, `VariantsSection`, sharing `NewGameSection`), the preview column (`NewGamePreview.tsx`: the starting board from `utils/startingBoard.ts`, At a glance and Create), and the draft with its checks, remembered settings and submit in `hooks/useNewGameDraft.ts` (storage and the request body in `utils/newGameDraft.ts`). `waitingRoom/` holds the page a `pregame` match shows in place of the board (`WaitingRoomView.tsx`, laid out with the new game page's styles): `SeatList.tsx` (a seat per country in play: claim, switch, leave, and the host's Remove), or, in a game whose countries are drawn, `PoolList.tsx` (the players in sign-up order and the open places, with Sign up), `InviteCard.tsx` (the link, and a private game's passcode for a player who knows it) and `StartPanel.tsx` (the starting board, At a glance and the host's Start, locked by `utils/waitingRoom.ts startProblem`) and, under it for a seated player, `WaitingRoomChat.tsx` (the match's public press before Start, through `usePressSync` and the Press section's `PressMessageList` and `PressComposer`); its calls and the removed-player notice are in `hooks/useWaitingRoom.ts`. `legal/` holds `PrivacyPolicyPage` (`/privacy`) and `TermsOfServicePage` (`/terms`, its DMCA process in `CopyrightSection`), both linked from the lobby footer, `AuthModal` and the account menu and framed by `LegalPage`. `globalStats/` holds the public Statistics page (`GlobalStatsView`, `useGlobalStats`, `CountryResultsTable`, `CommonMovesPanel`, `HotSpotsPanel`, `AlliancesMatrix` in the War Ledger matrix's look, and `OpeningsPanel`, locked until 300 games). `stats/` holds the tabbed Campaign Statistics & War Ledger subcomponents embedded inside `GameOverModal` (`CampaignAwardsRow.tsx`, `StatsOverviewTable.tsx`, `SupplyCenterTimelineChart.tsx`, `DiplomaticSupportMatrix.tsx`, and `useCampaignStats.ts`). `modal/` holds generic modal primitives (`Modal.tsx`, `ConfirmModal.tsx`, `PromptDialog.module.css`). `tools/` holds `ToolsSidebar`'s collapsed rail, filter chips (`TurnHistorySelector.tsx`), `SaveSandboxModal.tsx`, and its sections (map controls, standings with `useStandingsSort` and the sandbox `Map Moves` toggle, press, sandbox tools), each taking only the props it reads. `DrawSection.tsx` (with `useDrawPanel.ts`) proposes and answers a draw, listing every power that must agree and who still has to answer. `StandingsSection` also allows switching commanded power in both solo sandboxes and Multiplayer Hypothetical Mode, and draws the letter button on each row that picks a country as a press recipient. `tools/PressSection.tsx` keeps which conversation is open and what is being written (its props built by `tools/press/pressSectionProps.ts`, which carries the match's press rule), and arranges `tools/press/` (`MobilePressSheet`, `PressRecipientBar`, `PressChannelTabs`, `PressMessageList`, `PressComposer`, `PressUnreadBadge`, `SpectatorPress` (a spectator's read-only public box), and `PressSuggestionCard`, the card a move suggestion arrives as; suggestions are drafted and viewed in the right sidebar, `macro/SuggestionDraftSidebar.tsx`). `pieces/` holds what a map piece is made of (`pieceFrame.ts`, `PieceOutlines.tsx`, `marks.tsx`, the themes' marks in `themeMarks.tsx` and one file per body in `pieces/styles/`, including the themes' `BlockPiece` and `BubblePiece`); `MapPiece.tsx` stays the one entry point that draws a piece and re-exports the rest.
- **Map Pack Resource & Loader (`maps/`, `frontend/src/map/`)**: Standalone 4-layer map packs live under repo-root `maps/<map_id>/` (`manifest.json`, `nodes.json`, `geometry.json`, `art/*.svg`, `style.json`, optional `openings.json`). `src/map/mapPackLoader.ts` fetches the active pack from `/api/maps/<map_id>` in the look the player's theme picks (`manifest.skins`, applied by `mapSkins.ts`), `buildMapLayout.ts` builds the canonical layout and power metadata, and `mapPackStore.tsx` exposes `<MapPackProvider>`, `useMapPack()`, `getPowerMeta()`, and `getAllPowers()`.
- **Game Options (`gameOptions/`)**: The options a host picks on the new game page. `registry.ts` holds one `GameOptionDef` per `GameRules` key (`types.ts`; a missing key fails to compile), each in its own file under `options/` with its control, its default, a guard for stored values and the chip `RulesSummary.tsx` draws. The Variants card, At a glance, remembered settings and the request body all read the registry, so an option is added in one place.
- **Cartographic Metrics (`data/`)**: Font metrics (`mapTextMetrics.ts`) and territory abbreviation helpers (`provinceAbbreviations.ts`).
- **Custom Hooks (`hooks/`)**: Reusable React hooks for WebSockets (`useDiplomacyWebSocket`), phone layout media queries (`useCompactLayout`), display settings (`useDisplayPrefs`), and the turn selector (`useTurnHistory`), what the open game's rules mean for the board (`useMatchRules`: countries left out, a custom start, a Setup turn, provided by App through `MatchRulesContext`), plus the App state hooks named for what they do: the open game, seat, board and lobby list (`useGameSession`) and what keeps them current, the socket, first load and fallback poll (`useGameSync`, called with the turn alerts, the sandbox exit and the game-over modal through `useAppSync`), Hypothetical Mode, the scenario reset and saving a sandbox (`useSandboxSession`) and the effect that closes a match's private copy (`useSandboxExit`), orders, finalizing, resolving and the clock buttons (`useMatchActions`), opening the Solo Sandbox (with board-state export when invoked from an active game), creating, joining, surrendering and leaving a match and picking a sandbox power (`useSeatActions`), watching a match without a seat (`useSpectate`), the creator's admin modes (`useAdminMode`: whether Turn and Clock Settings and Edit Board are open, with the `useAdminDirectEdit` session; `useAdminActions`: what the top bar's admin and past-turn buttons do), the ways off the board and signing out, each asking first about staged Edit Board changes (`useBoardExits`), the address bar, game links and Back/Forward (`useGameRoute`), a Copy button's "Copied" moment (`useCopyFeedback`), the signed-in user and sign-in modal (`useAuthSession`), the rails (with automatic collapse below `1200px`/`960px` for tablets and narrow desktops), phone sheet and tools drawer (`useWorkspaceLayout`) and the toast (`useToast`). Press is the exception: its messages live in `lib/pressStore.ts`, outside React, filled by the game socket and by `usePressSync` (`hooks/usePress.ts`, called from `GameWorkspace`), so the Press section, the collapsed rail, the phone `Press` button (`mobile-press-toggle`), and the drawer launcher share it without props through App. A move suggestion (or a Spring 1901 opening being previewed) is held the same way in `lib/suggestionStore.ts`, and `useSuggestionBoard` (`hooks/useSuggestion.ts`, called from `GameWorkspace`) swaps it onto the map.
- **Types (`types/`)**: TypeScript type contracts (`diplomacy.ts`, `newGame.ts` for `GameRules` and `CreateGameRequest`, `lobby.ts` for `MatchStatus` and the lobby browse rows, `turnClock.ts` for `TimerSettings` and `PhaseTimer`, `stats.ts`, `globalStats.ts`, `mapPack.ts`), strictly synchronized with the models in `backend/domain/`.
- **Pure Utilities (`utils/`)**: Pure algorithmic helpers and math (`orderHelpers.ts`, `orderBuilders.ts`, `orderProgress.ts`, `optimisticOrders.ts`, `adminHelpers.ts`, `timerHelpers.ts`, `mapCameraHelpers.ts`, `sheetHelpers.ts`, `historyHelpers.ts`, `pressHelpers.ts`, `lobbyBrowse.ts`, `displayPrefs.ts`, `gameRoute.ts` for `/game/<id>` links, `themePieces.ts` for the pieces a theme brings). `lib/apiBase.ts` and `lib/api.ts` hold the one `API_BASE` every request builds its URL from.
- **Stylesheets (`styles/`, `*.module.css`)**: `styles/index.css` declares the cascade layers `base, components, compact` and imports `tokens.css` and `base.css` into `base`. `main.tsx` imports it first. Every component has a `Foo.module.css` beside it holding its `@layer components` rules and its `@layer compact` phone overrides (`src/App.module.css` holds the shell and the loading and error screens; see [docs/frontend/styling-and-themes.md](docs/frontend/styling-and-themes.md#component-stylesheets-css-modules)). The modals share `components/modal/Modal.tsx`. `styles/cssGuard.test.ts` fails on a stylesheet outside `styles/` and `*.module.css`, on a module rule outside `@layer components` or `@layer compact`, and on a `styles/` sheet that `index.css` does not import into `base`.
- **Responsive Layout (`*.module.css`)**: Phone-specific styles grouped exclusively under `[data-layout='compact']`.
- **Tests**: co-located `*.test.ts[x]` files. Hook and component tests opt into jsdom with a `// @vitest-environment jsdom` first line and use Testing Library. `test/setup.ts` adds the jest-dom matchers and cleanup.

---

## 4. Domain Knowledge & System Invariants

When reading or modifying code in this repository, always preserve these game rules and architectural invariants:

### 1. Game Phases & Resolution Cycle
The game cycles through three standard phases per year:
1. **Movement (`M`)**:
   - `Spring <Year> Movement` ➔ if dislodgements occur, advances to `Spring <Year> Retreats`, else advances directly to `Fall <Year> Movement`.
2. **Retreats (`R`)**:
   - Dislodged units must choose an unoccupied adjacent province that was not the attacker's origin and not contested by bounce, or `DISBAND`.
   - After resolving retreats, advances to `Fall <Year> Movement` (from Spring) or `Winter <Year> Adjustments` (from Fall).
   - A dislodged unit with no retreat order disbands. `create_default_orders` follows the rulebook: unordered units hold, dislodged units disband, and builds are waived. Nothing is built or retreated on a player's behalf.
3. **Winter Adjustments (`A`)**:
   - Compares total Supply Centers (SCs) owned with existing unit counts.
   - If `SC > Units`: Owning power builds units (`BUILD`) in vacant home SCs (`count` builds allowed).
   - If `SC < Units`: Owning power disbands surplus units (`DISBAND`) anywhere on the board (`count` disbands required).
   - If `SC == Units`: No adjustments needed.
   - Advances to `Spring <Year + 1> Movement`.
- **Invariant**: `GameState.ownership` also holds land provinces that are not supply centers, claimed by the last power whose unit ended a movement or retreat phase there (`engine/adjudicator/territory.py`). They only colour the map. Anything that counts centers (builds, standings, victory, who is still in the game, the diplomacy engine's `set_centers`) goes through `supply_center_owners` (backend) or `supplyCenterOwners` (frontend).
- **Invariant**: A dislodged unit's server default is a non-explicit `DISBAND`. The UI treats it as unordered (`isChosenDisband`) on the live turn and shows DISBAND only once the player picks it. A build slot's server default is likewise a non-explicit `WAIVE`, shown as unordered (`isChosenWaive`) until the player picks Waive.

### 2. Adjudication Library (`diplomacy>=1.1.2`)
- Turn adjudication in `backend/engine/adjudicator/` interfaces with the standard Python `diplomacy` package (`diplomacy.Game`). `resolver.adjudicate_turn` runs a phase and hands the readback to `movement.py`, `retreats.py` or `adjustments.py`, which share a `ResolutionContext` (`context.py`).
- Custom conversions exist in `translator.order_to_diplomacy_str` to translate internal Pydantic `Order` objects into official DATC order strings (e.g. `A PAR - BUR`, `F NTH S A BEL - HOL`, `A LON R WAL`, `A BUD B`).
- Do not bypass `resolver.create_diplomacy_game()` or hardcode ad-hoc combat resolution logic without verifying against the test suite.

### 3. Multi-Game Rooms & Scoped State
- The backend supports multiple concurrent games, lobbies, and sandboxes in `GAMES: Dict[str, GameState]`.
- Every route that acts on a game names it: a path `{game_id}` or a required `?game_id=<id>` query parameter (`/api/order`, `/api/finalize`, `/api/adjudicate`, etc.). Leaving it out answers `422`.
- **Invariant**: There is no default game. Nothing falls back to a board when a request or the client names none: `resolve_game` takes a required id, every `game_id` query parameter is required (`tests/unit/api/test_game_id_required.py`), and `activeGameId` is `''` until the player opens a game. A board shared by every visitor would let one of them change what all the others see.
- Always pass `activeGameId` in frontend API requests.
- **Invariant**: A caller sees hidden orders only for a seat they hold. The server finds it from their token (`viewer_power_for`, `caller_holds_seat`); a `power` a client names only picks among its own seats. `sanitize_game_state_for_viewer` masks foreign orders and issues and rebuilds `preview` from what the viewer may see. Every response or broadcast of a live match's `GameState` goes through it. The game socket learns who is connecting from an `auth` first message (`?handshake=1`), never from the URL.
- **Invariant**: Masking does not depend on `status`. A lobby nobody has joined yet, or a match that dropped back to one player, is `waiting` but still hides that player's orders.
- **Invariant**: `GameState.preview` is a guess at the phase being played (the viewer's own orders, everyone else holding), never a resolved phase, and nothing may present it as one. It is rebuilt per viewer, never saved, and `null` once there is a winner. A resolved phase is read from `GET /api/history`; an `"Admin"` history snapshot keeps its board edit in `admin_resolution`.
- **Invariant**: Orders are public once their phase has resolved. `GET /api/history` serves only the `GAME_HISTORY` snapshots `execute_adjudication` takes just before a phase resolves, so the phase being played is never among them (rollback pops the one it restores). A private sandbox (`sbx_`) id, whose snapshots hold its owner's live orders for the match's current turn, is served only to the holder of the seat it was copied from (`require_own_seat`), and `GET /api/history/stats` never serves one. Otherwise it uses the same passcode rule as `GET /api/game` (`require_view_access`).
- **Invariant**: The public lobby (`GET /api/games`, `/api/games/browse` and every `/ws/lobby` payload) lists only what `storage.lobby.public_summaries` returns: never a private campaign, a sandbox or a draft. The lobby socket sends one payload to everyone, so it can hold nothing per-viewer. A player's own private games come from `GET /api/games/mine`, and browse rows carry no emails or user ids.
- **Invariant**: Unsigned dev tokens are trusted only with an explicit `ALLOW_INSECURE_DEV_AUTH=true` (never `ENVIRONMENT` alone), never on Cloud Run (`K_SERVICE`/`K_REVISION`) or under `ENVIRONMENT=production`, and only with an unexpired `exp`; one helper (`decode_unverified_dev_token`) does the decode.
- **Invariant**: Anything that belongs only on a developer's machine (dev tokens, the test seed, guest seats, the API docs) is gated through `runtime_mode`, never a fresh `os.getenv("ENVIRONMENT")` check. Local mode is opt-in (`ENVIRONMENT=development|test`) and hosted (Cloud Run or `ENVIRONMENT=production`) always turns it off, so a process with nothing set behaves as production.
- **Invariant**: A `user_id` in a request body names a seat only through `resolve_seat_user`: a signed-in caller is always their token's id, and a caller with no token may name only a non-account id, and only in local mode. Otherwise a stranger could sit down as a player, which also skips a private match's passcode.
- **Invariant**: The creator has no override on seats. `verify_power_authorization` lets only a seat's holder order, clear or finalize for it, and order responses are masked by `viewer_power_for(caller)`, never by the power the request named. The host changes the board only through logged admin actions.
- **Invariant**: An account id is what a caller would claim to act as someone, so no summary leaves the server with another account's id. `sanitize_summary_for_viewer` blanks every participant `user_id` and `creator_id` that is not the viewer's own (`viewer_ids`, defaulting to the request's `bind_viewer`); the lobby passes `viewer_ids=()`, and a broadcast gives each signed-in socket its own copy. The frontend finds the player's seat in a summary fetched with their token (`apiFetch`). A private match's summary without view access is `redact_private_summary`.
- **Invariant**: Who is calling comes only from the verified token. Nothing reads `X-User-Id` / `X-User-Email`, and an admin request body carries no `user_id` / `email`; `POST /api/admin/acknowledge` records the token's own ids and seats (a guest may name only a seat claimed without an account).
- **Invariant**: A game in memory with no summary (`lacks_summary`: not a private `sbx_` copy) has no seats, owner or passcode on record, so it counts as a live match nobody may enter or administer. Every check refuses it, and `is_multiplayer_match` keeps its orders masked.
- **Invariant**: A row that cannot be read withholds its game. `build_summary_from_row` builds the summary from the normalized `multiplayer_games` columns and `game_participants`, takes privacy only from `game_type`, and returns `None` (logged at `WARNING`) when `game_type` or `status` is missing or unknown or a participant does not validate, so a broken private game is never shown as public.
- **Invariant**: The lobby sync evicts only a game it already knew of before its read began, and nothing evicts a game with `has_unsaved_work` (its board in `UNSAVED_GAMES` or its press in `PRESS_UNSAVED`).
- **Invariant**: A phase resolves once: `execute_adjudication` holds the game's `adjudication_lock` and returns without resolving when the board is no longer on the turn the caller decided to resolve (`expected_turn`). Chained phases run in its loop, never by calling it again, so the lock never nests.
- **Invariant**: A broadcast builds one masked state per viewing power, sends concurrently, and drops a socket that does not accept a send within `SEND_TIMEOUT_SECONDS`. An unexpected socket error is logged, not swallowed.
- **Invariant**: A summary's `board` preview leaves the server only on `GET /api/games/mine`. `sanitize_summary_for_viewer` drops it unless called with `keep_board=True`, so a new summary response is safe by default. It holds ownership and unit positions only, never orders, retreats or builds.
- **Invariant**: A spectator (a multiplayer match open with no seat, `isSpectating`) never sends a `power`, on HTTP, the socket or press. Without a token, a named `power` picks a seat claimed without an account (`caller_holds_seat`), which would show that seat's hidden orders. The power a spectator looks at is client state (`watchedPower`), never `active_power`.
- **Invariant**: Every route that takes a private match's passcode checks it with `security.passcode` (`require_passcode`, or `check_passcode` on the socket), which counts wrong ones per client address and match and answers `429` (socket `4429`) past the limit. Never compare a passcode anywhere else. `GET /api/game` checks it before `tick_timer`, so a refused caller cannot resolve a deadline. A passcode (and a token) never travels in a URL, because Cloud Run logs full URLs: HTTP routes read the `X-Passcode` header only, and the game socket reads it from its first `auth` message.
- **Invariant**: An `AdminActionLogEntry.acknowledged_by` stores whoever acknowledged (user id, seat, `guest`), and never leaves the server as stored: `sanitize_admin_log` keeps only the viewer's own `user_id` and the nameless tokens (a seat, `guest`), scrubs any legacy email tokens, resolves `actor` dynamically from `actor_id` / `PROFILE_NAMES`, and clears `actor_id` on outgoing copies. The viewer is `bind_viewer` (set in `saved_sandbox_guard` for every HTTP route) or the socket's own identity; a new path that builds a viewer's `GameState` must go through `sanitize_game_state_for_viewer` (or `with_sanitized_admin_log`) and hand it the socket's `viewer_ids`.
- **Invariant**: A game link (`/game/<id>`, `gameLink`) holds only the game id, and nothing writes a passcode into the address: a private match's link asks for it through Join with code. Only `mp_` ids are linkable (`isLinkableGameId`); a sandbox's id is never put in the address.
- **Invariant**: `GameState.active_power` is shared by everyone in a game, so it never identifies a multiplayer player. The client takes the player's power from `resolvePlayerPower` (their claimed seat), and `join` reports the joiner's power only in its own response.
- **Invariant**: Memory is authoritative for a loaded game. Supabase only supplies games this process has not loaded, so never replace `GAMES` or `GAME_SUMMARIES` entries for a loaded game with a database copy. Call `persist_game` after every change to a game.
- **Invariant**: `SecurityHeadersMiddleware` in `backend/main.py` must remain pure ASGI (never `@app.middleware("http")` / `BaseHTTPMiddleware`) so `BackgroundTasks` on order endpoints (`persist_game`, `broadcast_game_update`) never stall keep-alive HTTP requests, and Supabase HTTP calls share the loop-bound pooled client via `supabase.get_http_client()`.
- **Invariant**: A failed Supabase read raises `SupabaseUnavailable`, and must never be treated as "no such game". Only a successful read that lacks an already saved game means it was deleted; `UNSAVED_GAMES` marks the games that may have no row yet.
- **Invariant**: Every `GameRules` field defaults to how games played before that option existed, so a save or row without it loads as the game it always was, with no migration (the `multiplayer_games.rules` column holds the whole object). Rules are fixed when the game is created: nothing edits them afterwards, and a rollback or scenario reset carries them over. The server enforces every rule where its action is taken (the press rule in `api/press.py`); the client only mirrors it. See [docs/features/new-game.md](docs/features/new-game.md).
- **Invariant**: A new match is `pregame` (its waiting room) and takes no turn action until its host's Start: `reject_if_not_started` (`services/order_guards.py`) refuses orders, finalizing, resolving, the clock, admin turn controls, board edits, Hypothetical Mode and scenario loads with `409`, so a new route that acts on a turn calls it too. Nothing starts a match by itself. The status is not named `lobby`, because older migrations re-applied on every deploy rewrite that value to `waiting`.
- **Invariant**: The waiting room's removal counts (`MultiplayerGameSummary.lobby_removals`) are keyed by account id and never leave the server (`sanitize_summary_for_viewer` sends `{}`). A client tells its own player is the host from `creator_id` (kept only in the host's own copy, `hostsGame`), and shows the Host tag from `host_power`, the host's seat, which is `null` while a host has none (the new game page seats nobody). The start and remove routes decide it with `is_creator`, and only the host leaving their own seat passes the role on or deletes an empty waiting room.
- **Invariant**: In a random draw (`GameRules.assignment` `random`) a sign-up holds a seat the server picks (`pool_place`), which is only a place in the pool until Start deals the countries out with `secrets.SystemRandom` (`draw_countries`). Nothing names that seat as a country before the draw (`drawPending` on the client), and a waiting-room message from a drawn game is named by its `seat_since`, never by its seat's country.
- **Invariant**: A country the host left out (`GameRules.inactive_powers`) starts with no units and neutral home centres, and has no seat: `join` refuses it, the lobby and search never count it, and a scenario reset clears it again (`leave_out_inactive_powers`). On the client every list of a match's countries goes through `usePowersInPlay` / `powersInPlay`, never the map's full power list.
- **Invariant**: A match with `GameRules.starting_forces` `choose` opens on a Setup turn (Winter Adjustments the year before the map's start, `engine/setup_turn.py`) on an empty board. An undecided build slot there resolves as the centre's usual starting unit (`fill_unpicked_setup_slots`, in `adjudicate_turn`), and `/api/finalize` fills the finalizing player's undecided slots the same way before marking them explicit, so only an explicit Waive leaves a home centre empty. Statistics drop the Setup snapshot (`played_history`), and a custom-start game records no openings.
- **Invariant**: The new game page's stored settings never hold a passcode: the last created game's settings (`localStorage`, `traitorous_last_game_settings`) keep no name either, and the draft in progress (`sessionStorage`, `traitorous_new_game_draft`) drops the passcode. Both are sanitized when read back.
- **Invariant**: A board is loaded only by whatever opens it (a game link, Create, Join, the lobby). `applyServerState` takes any game's state, so a load the player did not ask for, landing after Create or Join, would replace the match's board.
- **Invariant**: Write a creator check once. Whether a caller is a match's creator is `security.creator.is_creator` (`creator_id == user_id`), never an inline comparison or email match.
- **Invariant**: User identity and display names resolve strictly by UUID (`public.profiles` / `PROFILE_NAMES`), never by email or `email.split("@")[0]`. Never store emails, `created_by`, UUID participant `display_name`, or UUID `admin_log.actor` in persisted game JSON (`save_game_to_db`, `serialize_participant_for_rpc`, `_serialize_state_for_db`). Every public name lookup goes through `storage.profiles` (`resolve_display_name`, `resolve_participant_name`, `resolve_host_name`, `resolve_actor_name`), defaulting missing profiles to `"Envoy"` and rejecting `@` in usernames at signup, profile update, and DB trigger.
- **Invariant**: Games live in one process, so the service runs a single instance (`--max-instances 1`, also set in `scripts/deploy.*` and Terraform). A second instance would overwrite resolved turns, and players on it would not see each other's updates.
- **Invariant**: A finished game's stats record (`storage/game_results.py`, `public.game_results`) is written once at completion (`record_completion` in `_resolve_phase`) and removed whenever its winner is removed (`sync_summary` calls `mark_result_removed` for a rollback, a scenario reset or anything else that un-wins a game), so a game never counts twice. It holds no user ids or names and outlives its game (`game_id ... on delete set null`). `persist_game` flushes it after the game row, and `has_unsaved_work` counts a queued one.
- **Invariant**: A game is over once it has a `winner` or agreed `draw_powers`. Every "is the game finished" check goes through `engine/game_over.is_game_over` (frontend `utils/gameOver.isGameOver`), never `winner` alone; only "who won" reads `winner` / `draw_powers`. A draw is unanimous (#613): it is shared by every power still in the game (`engine/draws.remaining_powers`: seated, not surrendered, holding a centre or a unit), any one of them can decline, and a surrendered, eliminated or unseated power has no vote. A proposal (`GameState.draw_proposal`) is public, holds only for the turn it names, and `accept_draw` re-checks that its members are still exactly the remaining powers before it ends the game, so it never widens a draw a client named too narrowly or ends one a newly seated player never saw.
- **Invariant**: Deleting an account (`DELETE /api/account`, `services/account_deletion.py`) takes the account from the token alone, changes nothing until the account's games are read (a failed read is 503) and the Supabase Auth delete succeeds, then vacates its live seats as leaving does, keeps its finished seats under `DELETED_ACCOUNT_ID` (which `names_an_account` makes unclaimable; in the database both `user_id` and `guest_id` are null) and deletes its sandboxes. Its still-valid tokens are refused through `DELETED_ACCOUNT_IDS` in `get_current_user`. See [docs/features/account-deletion.md](docs/features/account-deletion.md) (#591).
- **Invariant**: Leaving a finished game (it has a winner or an agreed draw) never vacates a seat or deletes the game. `leave_game` stamps the caller's seats `hidden_at`, which only takes the game out of their `GET /api/games/mine` (`storage.lobby.summaries_for_user`); the seat keeps it in their history and career stats, and the board is left as it ended.
- **Invariant**: Custom map art is drawn inline in the page (`dangerouslySetInnerHTML`), so `security.map_assets` is an allowlist: every `href`/`src`, `url()` and `<style>` reference must be a local `#id` (checked with control characters removed, since browsers ignore them in URLs), and scripts, event handlers and animation elements are refused. The response CSP (`script-src 'self'`) is the backstop, not the defence.
- **Invariant**: An order whose type the phase does not take, or with a field over 64 characters, is refused with `422` before it is stored (`validate_order_phase`, after authorization, and `validate_order_lengths`). A well-formed but illegal order is stored, reported and resolved as a hold.
- A live match resolves by itself once everyone it is waiting for has finalized (`services.readiness.everyone_is_ready`). This is checked after a turn resolves and after a player leaves or surrenders. A retreat or adjustment phase no player is involved in plays out at once, but a movement phase always waits, so a match with nobody left playing never runs on.

### 4. Sandbox ("War Room") Mode Isolation
- Sandbox mode allows a player to test orders for all 7 Great Powers without submitting real moves.
- **Opening a Sandbox**: Making a sandbox needs an account. The lobby's New Sandbox calls `POST /api/games/new-sandbox`, which builds a fresh Spring 1901 board as a new `saved_<8-hex>` sandbox. A board's Save Sandbox calls `POST /api/games/save-sandbox?game_id=<id>`, which copies the board into one: a live match only as the caller may see it (`require_view_access`, then `sanitize_game_state_for_viewer`, so opponent orders are `HOLD`), with no clock and its resolved history (`collect_export_history`). `POST /api/games/solo-sandbox` still mints, resumes or exports into a draft `solo_<8-hex>` sandbox (`is_sandbox=True`, `is_draft=True`) and backs Studio playtest, but no frontend control calls it and the frontend keeps no draft id in `localStorage`. A sandbox has no address: it opens from the lobby, and the E2E scenarios make their own (`frontend/e2e/sandbox.ts`). Drafts are excluded from public lobby listings and `/ws/lobby` broadcasts and are evicted first when `MAX_ACTIVE_GAMES` is approached.
- **Multiplayer matches** are shared, so `POST /api/sandbox/enter` gives the player an ephemeral private branch under its own `sbx_` game id, recorded in `PRIVATE_SANDBOXES` and keyed to the real match's live `(season, year, phase)` turn in `PRIVATE_SANDBOX_TURNS`. Other powers start on default orders so the copy cannot reveal their plans, and it is never saved, listed or shown to other players (`saved_sandbox_guard` blocks non-seat-holders with `403`, `/ws/games/{game_id}` closes with `4403`, and `/api/history` serves its stepped turns to the seat holder only). Inside Hypothetical Mode, the right sidebar becomes `HypotheticalSidebar` (every power's units, grouped by nation, with nation and unit-type filters and Resolve Phase), the map shows every power's orders, and players step turns forward (`POST /api/adjudicate?game_id=sbx_...`) without affecting the real match. `POST /api/sandbox/exit` restores the real board and orders unchanged without mutating the live match, while preserving the ephemeral branch across exit/re-enter for the current live turn (unless the seat is vacated). `clear_ephemeral_sandboxes_for` erases all ephemeral branches as soon as the real match's turn ends (adjudication, scenario load/seed, rollback, set-turn, or admin board edit), and `useGameSync` auto-exits Hypothetical Mode on turn change.
- **Solo and saved sandboxes** have one player. Entering checkpoints the real state in `SANDBOX_CHECKPOINTS[game_id]` and its history in `SANDBOX_HISTORY_CHECKPOINTS[game_id]`, and resumes any existing `SANDBOX_BRANCHES[game_id]` if the real board stayed on the same turn; exiting saves the hypothetical branch into `SANDBOX_BRANCHES[game_id]` and restores the exact real board, orders and history unchanged until the real turn advances/resets.
- **Promoting Draft Sandboxes**: Saving a draft sandbox via `POST /api/games/save-sandbox` with a user-chosen name prompts via `SaveSandboxModal` and promotes the draft in-place (`is_draft=False`, updating name, participants, and owner attribution) without needing a duplicate game.
- **Invariant**: A saved sandbox (`saved_` id, `is_sandbox`) belongs to the account that saved it. `saved_sandbox_guard`, a dependency on every HTTP router in `main.py`, refuses anyone else on any route that names it (path or `?game_id=`), and the game socket closes with `4403`. A guest's saved sandbox stays open, like a guest's seat. Frontend calls go through `authedFetch` so the owner's token always reaches the server.
- **Invariant**: Turns stepped through in a solo sandbox are hypothetical, so leaving it restores `GAME_HISTORY` too. Otherwise they would show in the turn selector as real turns and become admin rollback targets.
- **Invariant**: Never write foreign sandbox moves into authoritative non-sandbox match state. The sandbox write endpoints answer `409` when called on a live multiplayer match.

### 5. Surrender & Civil Disorder
- A player can surrender an active seat (`POST /api/games/{game_id}/surrender`).
- Surrendered powers are marked in `surrendered_powers: List[Power]`.
- Units belonging to surrendered powers enter **Civil Disorder**: they default to hold (`HOLD`), do not offer support, build nothing, and auto-disband if forced to retreat or if down in supply centers during Winter adjustments. `put_into_civil_disorder` also drops any retreat or build the player had already chosen.
- Empty seats behave the same way, because nobody ever gave those powers orders.
- **Invariant**: Only a different player taking the seat brings a power out of Civil Disorder. A player who surrendered and stayed to watch keeps the seat, and opening the game again (a game link, Resume) re-enters it through `join`, which leaves that seat surrendered (`surrendered`, `surrendered_at`, `joined_at` unchanged). On the client a surrendered seat's live board is read-only like a spectator's (`utils/workspaceReadOnly.ts`), and its Finalize button reads Civil Disorder; its Hypothetical Mode copy stays playable.

### 6. Turn Clock
- `GameState.timer` is `None` until the clock starts, so matches without one are untimed. The host picks the pace on the new game page (`TimerSettings.mode`: `live` votes on each Movement phase, `long` runs every phase for whole days, `off` has no clock), and the clock starts at the waiting room's Start. The rules are in `backend/engine/phase_timer.py` and [docs/guides/rulebook-reference.md](docs/guides/rulebook-reference.md).
- **Invariant**: Nothing runs in the background, because Cloud Run scales to zero and only gives CPU during requests. Deadlines are absolute times in the saved game, and `tick_timer` acts on them from `GET /api/game` and the game WebSocket.
- **Invariant**: `execute_adjudication` resets the clock before its first `await`, so two polls can never both resolve one deadline.
- **Invariant**: The clock never holds a phase back. A phase still resolves as soon as everyone has finalized.
- History snapshots hold no clock, and a private sandbox never has one. Anything that moves a game to another turn outside `execute_adjudication` must call `start_phase_clock`.
- **Invariant**: Clock lengths come from `GameState.timer_settings`, never constants, and an open vote offers only the `vote_minutes` it was opened with. A host pause (`host_paused`) is lifted only by the host: `settle_timer` never reopens a vote from it and the ready route refuses it. Every host override of the clock goes through `api/admin_timer.py` and is logged for the players to acknowledge. A rollback and a scenario reset keep the current `timer_settings`, since they are match settings, not turn state.
- **Invariant**: A pause keeps the time left (`PhaseTimer.seconds_left`), and resuming a long-term game gives it back; only a live game starts afresh (a new vote). Pause requests exist only in a long-term game (`409` otherwise), with the same supermajority as extensions.

### 7. Cartography & Bicoastal Provinces
- Three provinces possess split coasts for Fleets:
  - `STP`: North Coast (`NC`) and South Coast (`SC`).
  - `SPA`: North Coast (`NC`) and South Coast (`SC`).
  - `BUL`: East Coast (`EC`) and South Coast (`SC`).
- Army movements ignore coasts; Fleet movements require explicit coast specifiers.
- Switzerland (`SWI`) is impassable terrain.

### 8. Display Preferences & Piece Styles
- Each player chooses a piece style, army and fleet marks and a unit size in the top bar menu. The rules are in [docs/frontend/map-renderer.md](docs/frontend/map-renderer.md) and [docs/frontend/state-management.md](docs/frontend/state-management.md).
- **Invariant**: Display preferences change only what one player sees. They never enter `GameState` or reach the FastAPI backend.
- **Invariant**: Everything read back from `localStorage` or `user_metadata` goes through `sanitizeDisplayPrefs`, because players can edit both.
- **Invariant**: A map look (`manifest.skins`, chosen by the player's theme: the look whose `themes` name it, else `defaultSkin`) changes only art and the `theme` / `typography` / `powers` style, never placements, nodes or geometry, so every look shares one layout. The loader applies it (`map/mapSkins.ts`), the backend checks it against `style.json` (`domain/map_skins.py`), `public.map_packs` stores it (`skins`, `default_skin`), and Studio bundles carry none. See [docs/features/map-looks.md](docs/features/map-looks.md).
- **Invariant**: Every map pack and look uses canonical slot filenames (`background.{svg,webp}`, `foreground.svg`): author art as SVG, bake the static `background` (blurs, gradients, grain, vignette) into a 2× WebP image (`kind: "image"`, via `scripts/map_cli.py bake-art` / `scripts/build_map_looks.py` + `scripts/rasterize_svg.mjs`, or client-side `<canvas>` on Studio upload in `ArtInspector`), keep `foreground` borders and coastlines as filter-free live SVG (`kind: "svg"`, no `<filter>`), and avoid full-board translucent `overlay` layers. A look painted in code instead of SVG (`europe_1901`'s Pearl, `scripts/map_look_pearl.py`) still bakes to a 2× WebP background, and its script stands in for `background.svg` (`PAINTED_LOOKS` in `test_map_skins.py`); a texture meant to show over strong fills is baked under them with the fills kept translucent, never put in an `overlay` (`map_validator.py` rejects live `<filter>` elements and warns on SVG backgrounds, overlays, and oversized foregrounds; `#621`).
- **Invariant**: Production reads map packs from `public.map_packs` (`SupabaseMapStore`), never from `maps/` on disk, so a new `MapManifest` field needs a column, a write in `upsert_map_pack`, and a read in `MANIFEST_SELECT` / `manifest_from_row`. Local dev, the unit tests and E2E all read `maps/` directly and cannot see a field the row drops; a round-trip test through the store (`test_supabase_map_store.py`, `test_postgrest_live_map_packs.py`) can.
- **Invariant**: A map pack resource may be cached for good only at a URL naming the pack's current version (`?v=`, `MapStore.get_pack_version`); the manifest that names it is always revalidated, and drafts are never cached. Anything that changes a pack moves its version: a `map_packs` write bumps `updated_at`, and so does an art upload (`storage/supabase_map_assets.py`). `SupabaseMapStore` keeps layers and art in memory until that version moves. See [Caching & Pack Versions](docs/architecture/map-agnostic-engine.md#caching--pack-versions).
- **Invariant**: A failed account read must never be treated as "no saved value", because the upload that follows would overwrite the player's choice. Only a successful read that finds nothing means the account is empty.
- **Invariant**: All piece styles (including `classic`) share the single layout that `src/map/` builds from the map pack's `style.json` (unit, star, dislodged and name positions per province) and bind to it declaratively via `PIECE_STYLE_SPECS` (`components/pieces/pieceStyleSpec.ts`). Fix layout problems once in the map pack's `style.json`; the rims and highlights around pieces are shared by every style.
- **Invariant**: Anything that draws a piece on the map, or measures one, applies the player's unit size (`usePieceScale` with `pieceTransform`, `components/pieces/pieceScale.ts`). Order layers instead draw inside `useScaledOrders`, at a damped scale in board points divided by it: a fixed board point there must be divided by `ctx.orderScale`, and anything fitted to a piece drawn at `ctx.pieceFit`.
- **Invariant**: Selecting or hovering a unit lifts its piece (`PieceLift`), and the player's own pieces wear `OWN_RIM`. Rings are only for state and orders (dislodged, disbanding, an explicit hold, a support to hold, a convoying fleet, build slots, ghosts), and `PieceOutline` / `PieceHoldOutline` fit them to the piece's real shape (a flag's `box`, a fleet plate's points), so no layer draws a ring of its own. A unit's possible targets are lit provinces, with nothing drawn on top of them.
- **Invariant**: A theme with pieces of its own (1901: `kriegsspiel` blocks, Aero: `bubble`s) always wins over the player's `pieceStyle` and `unitMark`: the board draws what `boardPieces` (`utils/themePieces.ts`) returns, and the saved choices stay untouched for the Default theme. Each style's markers (rings, badges, banners, arrow looks) come from its spec's `markers` (`UNIT_MARKERS` in `components/map/layers/units/markers/`), never from a style check in a layer, and theme pieces use no filters. A piece's gradients are its own (`usePieceGradientId` in `components/pieces/pieceGradients.tsx`), never referenced from another SVG's `<defs>`, because a gradient in a hidden SVG stops drawing everywhere.
- All piece bodies are drawn by `MapPiece` (`components/MapPiece.tsx`, the dispatcher and the one import path; the frame, outlines, marks and bodies live in `components/pieces/`), and everything around them takes its size from `PieceFrame`. Don't hardcode ring radii or badge offsets in the map's layers (`components/map/layers/`).

### 9. Phone Layout
- Phones get a compact layout, chosen by `useCompactLayout()` from `COMPACT_LAYOUT_QUERY` and written on the shell as `data-layout`. The rules are in [docs/frontend/styling-and-themes.md](docs/frontend/styling-and-themes.md#responsive--layout-specifications).
- **Invariant**: Every phone style lives in the `@layer compact` block of a component's `*.module.css`, under `[data-layout='compact']` (`:global([data-layout='compact'])` in a module). Don't add width `@media` rules, so the breakpoint stays in one place.
- **Invariant**: CSS-module class names are hashed, so no test, script, or cross-module `:global(.<module-class>)` selector may reference one (global classes defined in `styles/*.css` are still fine, and `cssGuard.test.ts` rejects any other `:global(.class)`). State is a `data-*` attribute (`data-active`, `data-status`, `data-variant`), and tests and selectors use roles, text, `data-testid` or the attribute. A `@keyframes` from `base.css` is named with `global(name)` last in the `animation` value, or the module renames it and nothing animates. A rule that must beat another module's rule never relies on which module loads first: use a more specific selector or put both in one file.
- **Invariant**: Prioritize the desktop (`1440×900`) UX first while keeping mobile (`390×844`) up to date through shared components and `@layer compact` rules rather than parallel UI forks. Every user-visible change must verify desktop and phone E2E screenshots of the same states.
- **Invariant**: The cascade order between layers is `base, components, compact`, declared once in `src/styles/index.css`: a phone rule beats a wide rule whatever its specificity. Nothing may be unlayered, because unlayered CSS beats every layer. `styles/index.css` must be the first CSS `main.tsx` imports. Vite orders CSS by first import and its minifier drops the `@layer` line once the blocks already come in order, so a sheet imported earlier is either unlayered (and beats everything) or, if it opens `@layer compact` or `@layer components`, fixes that layer's rank before the others. Order still decides ties inside one layer.
- **Invariant**: A wide rule that beat a phone rule on specificity (a `:hover` rule against a plain phone rule, say) loses to it under layers. When a phone rule sets a property that a more specific wide rule also sets for the same element, restate that wide rule's state in the `compact` layer (the module's own phone block). The same holds for phone rules that are not scoped by `[data-layout='compact']` (the `.compact-*` family, the shell height, the `(hover: none)` rule): they now beat every wide rule on desktop too, so a wide rule on those elements needs the phone block to be told. Check a stylesheet change by comparing every element's box and computed style, plus forced `:hover` and `:focus`, between `main` and your build, not by reading the CSS. For a move into a module, match elements by DOM position and ignore the class attribute.
- **Invariant**: The compact layout must not change the wide one. Check a change by comparing every element's box at 1440×900 before and after.
- **Invariant**: Phones have no sidebar rails. Orders live in the pull-up sheet (`MacroSidebar` with `variant="sheet"`, inside `BottomSheet`) and tools in the ≡ drawer (`ToolsSidebar` with `variant="drawer"`). Both variants arrange the desktop components' own pieces, so a change to an order control reaches both layouts. Don't copy one into the other.
- **Invariant**: The phone game area must never scroll. `.war-room-workspace` uses `overflow: clip`, because the lowered sheet runs off the bottom and a box with `overflow: hidden` can still be scrolled by focus, `scrollIntoView` or script, which slides the whole game screen up.
- **Invariant**: A box with `overflow` other than `visible` inside a flex column (the lobby, the phone shell) sets `flex-shrink: 0` unless it is meant to shrink. Its minimum height is then 0, so it collapses to its border when the column is short, and whatever comes next covers its buttons: the lobby's featured game did, on desktop.
- **Invariant**: No stylesheet uses `backdrop-filter` (`cssGuard.test.ts`). Without a GPU (Firefox with hardware acceleration off) each blurred box is redrawn on the CPU: blurred scrims and map overlays made a dialog take up to 370 ms to open. Dim with a mostly opaque background instead.
- **Invariant**: Nothing under or over the map (the map container, `MapFrame`, anything spanning the board) paints a CSS gradient or a blurred `box-shadow`, and a theme's page backdrop is off while the board is open. Without a GPU, Firefox redraws them for every frame of a pan or zoom, which held the board to 9–22 fps (#621). Paint such a look once into an image with `useBakedBackground` (`components/map/desk/`), as the desk and the frame's shadow are. `scripts/bench_map_camera.mjs` measures pan and zoom in Chrome and Firefox with and without a GPU.
- Hover handlers use `onPointerEnter`/`onPointerLeave` and ignore `pointerType === 'touch'`, so a tap never leaves a hover highlight behind.
- **Invariant**: An expanded sidebar `<aside>` wraps its content in `SidebarBody`, which keeps the final width while the shell's width animates. Content placed straight in the `<aside>` re-wraps at every width on the way (#555).
- **Invariant**: On a wide screen both sidebars (`--sidebar-width`) float over a map that fills the workspace, so opening or collapsing one never resizes the map or moves the camera. Anything placed over the map keeps clear of them with `--map-inset-left` / `--map-inset-right` (`readMapInsets` in script), never a hardcoded width. On a phone the insets are 0 and the map container is restated as `position: relative` in its `compact` block.

### 10. Press (Chat)
- A multiplayer match has press: a public box and private threads (one per set of powers). Any message may be anonymous; a one-to-one anonymous message lands in the recipient's receive-only Backchannel inbox, not in the signed thread between the two. The rules are in [docs/backend/api-reference.md](docs/backend/api-reference.md#detailed-specifications-press) and [docs/frontend/sidebar-and-controls.md](docs/frontend/sidebar-and-controls.md).
- **Invariant**: Press is never part of `GameState`. It lives in `GAME_PRESS` and its own tables (`press_threads`, `press_thread_members`, `press_messages`), so it is not broadcast with the board, copied into a history snapshot or a sandbox, or undone by a rollback.
- **Invariant**: A stored `PressMessage` holds the real author and never leaves the server. Every response and socket push is built per viewer by `security.press` (`can_read`, then `view_of`): a private message goes only to its sender and recipients, and an anonymous `sender` is `null` for everyone but the author, the host included.
- **Invariant**: While an anonymous author is hidden, a private message's `recipients` in a reader's copy is the whole thread, author included. The real list leaves out exactly the author, so sending it would name them.
- **Invariant**: The `seq` a player is sent is that player's own count (`PressMessage.numbers`, set when the message is sent), never the game-wide `seq`, whose gaps show how much private press others exchange. Numbers are stored, not ranked on read, so dropping the oldest press past the cap never renumbers a feed.
- **Invariant**: Seated players read and send press. The seat comes from the caller's token; a `power` they name only picks among their own seats. A caller with no seat (a spectator, a host without a seat, a socket without a seat) who passes the view check reads the public box alone (`spectator_feed`, `spectator_view`), numbered by the stored `PressMessage.public_number` so private press leaves no gap, with an anonymous public author always hidden, even after the game has a winner. A spectator never reads a private message, not even after the game, and never sends.
- **Invariant**: Press visibility, anonymity and numbering never change when the game has a winner: private threads stay private and anonymous authors stay hidden, to everyone, forever. Press can still be sent after the game; only order suggestions are refused (`409`).
- **Invariant**: A failed press read raises `SupabaseUnavailable` and must never be treated as "no press", because the next message would be numbered over the stored press. A press save appends only the messages past the last saved `seq` to the press tables, and a game save never writes them.
- **Invariant**: An order suggestion (`PressMessage.orders`) holds only what its sender attached. The server never fills it from `game.orders` and never writes it into them, so sending one changes no `GameState`. It may be attached during any active phase (`Movement`, `Retreats`, or `Adjustments`) to public press (signed or anonymous, allowing any power so the author cannot leak), a signed private thread (sender and recipients), or a one-to-one anonymous backchannel (recipient only). Public suggestions also ride in `spectator_view`. A seated recipient follows it by sending their own units or build slots through `POST /api/orders/batch`, which refuses anything that is not theirs. On the client the draft and a viewed suggestion live in `suggestionStore` and are swapped onto the map like a past turn, never into `gameState.orders`.
- **Invariant**: Before Start (`pregame`) press is the waiting room chat: only seated players read or send it (no spectator feed, and `broadcast_press` skips spectator sockets for a `waiting_room` message), only signed public messages without orders are taken, and the press rule does not apply yet. A message keeps `waiting_room` and `seat_since` (the seat's `joined_at`, never an account id) so readers name its author only while the same player holds the seat. At Start it becomes public press, except in a no-press match, whose Start deletes it first (`delete_press`) and answers `503` if it cannot.
- **Invariant**: The host's press rule (`GameRules.press`) limits only what may be sent, never what may be read: under `public` a message with recipients answers `403`, and under `none` every message does until the game is over, when the public box opens (private messages stay refused). The Press section mirrors it (`pressRuleNote`) and the standings' recipient letters show only under `full`.
- **Invariant**: On the client, a conversation is marked read only while its message list is really on screen. `pressStore` drops press for any match or seat but the one on screen.

### 11. Telemetry & Observability (`backend/telemetry.py`)
- Production observability uses zero-dependency `stdout` JSON logs ingested out-of-band by Cloud Run's logging agent and turned into Cloud Monitoring metrics and dashboards (see [docs/guides/observability-and-dashboards.md](docs/guides/observability-and-dashboards.md)).
- **Invariant**: `TelemetryMiddleware` must stay pure ASGI (never `BaseHTTPMiddleware` / `@app.middleware("http")`), so `BackgroundTasks` on order endpoints do not block HTTP keep-alive connections.
- **Invariant**: Never emit dynamic IDs (`game_id`, `user_id`, raw paths, query strings) as metric labels. `resolve_route_template` maps matched `/api/*` routes to parameterized FastAPI templates and collapses unrouted paths to `/api/_unmatched`.
- **Invariant**: In Cloud Monitoring dashboards, `aggregation.groupByFields` must use unquoted singular `metric.label.<key>` (`metric.label.route_key`, never `metric.label."route_key"`), and `legendTemplate` must use plural `${metric.labels.<key>}` (never singular `${metric.label.<key>}`), otherwise charts drop labels and display raw dataset UUIDs in legends.
- **Invariant**: The privacy policy (`components/legal/PrivacyPolicyPage.tsx`, [docs/features/privacy-policy.md](docs/features/privacy-policy.md)) states what the app stores. A change that logs an id or address, adds an account field, browser storage, a third-party service or changes log retention updates it and its date in the same PR.
- **Invariant**: A hosted server stores no uploaded map art (Studio layers, `defs.svg`, flags) unless `backend/copyright_agent.json` names a DMCA agent registered with the US Copyright Office, which the Terms of Service (`components/legal/TermsOfServicePage.tsx`) shows. `is_map_art_upload_enabled()` is the one check; any new way to store a user's file goes through it. A change to what players may post or upload, or how content or accounts are removed, updates the terms and their date in the same PR. See [docs/features/terms-of-service.md](docs/features/terms-of-service.md) (#595).
- **Invariant**: A page loads no font or stylesheet from another host: web fonts are Fontsource npm packages served through `frontend/src/styles/fonts.css`, never a font CDN, and the CSP's `font-src` and `style-src` stay `'self'` (#592).
- **Invariant**: The version badge is the AGPL source offer, so a deploy ships only a commit on GitHub. `.github/workflows/ci.yml` stamps `VITE_GIT_COMMIT` with the pushed `github.sha` (#594).
- **Invariant**: "Diplomacy" is Hasbro's trademark, so it only ever describes the game, never names anything of ours: no title, `og:title`, logo, icon, heading, button, domain, listing or package name holds it, and a public page describing the game carries the non-affiliation line. New browser storage keys start with `traitorous_` (`lib/storageMigration.ts` renames the old `sloplomacy_*` / `diplomacy_1901_*` ones). See [docs/guides/trademark-hygiene.md](docs/guides/trademark-hygiene.md) (#596).
- **Invariant**: Keep `scripts/sync_gcp_monitoring.py` aligned with `terraform/monitoring.tf` and `terraform/dashboards.tf`, verified by `backend/tests/unit/test_telemetry.py`.

---

## 5. Agent Workflow & Development Rules

### 1. Mandatory Documentation Freshness Check
**Agents and contributors must actively inspect and maintain repository documentation.** Never leave documentation outdated when modifying code or discovering existing discrepancies.
- **Documentation Philosophy**: Document **systems, features, and cross-component interactions** (with Mermaid diagrams and invariants)—never file-by-file or helper-by-helper inventories. Every doc under `docs/` must include a `## Contents` table of contents linking its `##` sections.
- **Before Completing Tasks**: Check whether any changed features, APIs, models, architecture invariants, or deployment scripts affect existing docs.
- **Documentation Checklist**:
  - **User-Facing Feature Added/Changed**: Update or add the matching high-level doc in `docs/features/` and index it in [docs/features/README.md](docs/features/README.md) and [docs/README.md](docs/README.md).
  - **Runtime, Persistence, Secrecy, or Auth Invariant Changed**: Update the matching cross-cutting doc in `docs/architecture/` ([runtime-and-infrastructure.md](docs/architecture/runtime-and-infrastructure.md), [consistency-and-persistence.md](docs/architecture/consistency-and-persistence.md), [secrecy-and-authorization.md](docs/architecture/secrecy-and-authorization.md), [identity-and-auth.md](docs/architecture/identity-and-auth.md)).
  - **API Endpoints Changed/Added**: Update both the Endpoint Summary table and detailed endpoint sections in [docs/backend/api-reference.md](docs/backend/api-reference.md).
  - **Data Models / Schemas Changed**: Update Pydantic and TypeScript definitions in [docs/architecture/data-models.md](docs/architecture/data-models.md).
  - **Adjudication or Rule Mechanics Changed**: Update [docs/backend/adjudicator.md](docs/backend/adjudicator.md) and [docs/guides/rulebook-reference.md](docs/guides/rulebook-reference.md).
  - **Validator Rules Changed**: Update issue tables and code listings in [docs/backend/validator.md](docs/backend/validator.md).
  - **Frontend Layout, Map Interaction, or State Flow Changed**: Update the behavioral/interaction sections of [docs/frontend/sidebar-and-controls.md](docs/frontend/sidebar-and-controls.md), [docs/frontend/map-renderer.md](docs/frontend/map-renderer.md), or [docs/frontend/state-management.md](docs/frontend/state-management.md) (update [docs/frontend/README.md](docs/frontend/README.md) only when top-level structure changes).
  - **Infrastructure & Deployment Pipeline Changed**: Update [docs/guides/google-cloud-deployment.md](docs/guides/google-cloud-deployment.md) and [docs/architecture/runtime-and-infrastructure.md](docs/architecture/runtime-and-infrastructure.md).
  - **Telemetry, Log-Based Metrics, or Dashboards Changed**: Update [docs/guides/observability-and-dashboards.md](docs/guides/observability-and-dashboards.md).
  - **Developer Tools or Test Harness Changed**: Update [docs/guides/development.md](docs/guides/development.md) and [docs/backend/README.md](docs/backend/README.md).
  - **Top-Level Navigation**: Ensure newly added documents are indexed in [docs/README.md](docs/README.md) (and [README.md](README.md) if applicable).

### 2. Monolith Prevention & File Size Guardrails
To prevent files from growing into unmaintainable monoliths, agents and contributors must observe these modular architectural rules:
- **File Size Ceiling**: Target 150–350 lines per file. Any logic or component file exceeding **500 lines** must be decomposed into sub-modules, subcomponents, or hooks. (Static declarative data with zero tangled logic is exempt; map data belongs in the map packs under `maps/`, not in code).
- **Backend Router Separation**: Never add new route handlers directly to `backend/main.py`. Add them to their respective router in `backend/api/` or create a new modular router.
- **Frontend Subcomponent Extraction**: High-complexity UI components must extract sub-layers, modals, or tab views into subdirectories under `frontend/src/components/<feature>/` (e.g. `map/`, `macro/`, `lobby/`, `admin/`).
- **The Ratchet Rule for Legacy Files**: When modifying an existing file that exceeds 500 lines (e.g., `GameMap.tsx`, `App.tsx`, `MacroSidebar.tsx`), do NOT append monolithic logic blocks. Extract touched features into helper modules, hooks, or subcomponents. Leave the file smaller or unchanged in size.
- **Skill Playbook**: Follow the detailed guide in `.agents/skills/codebase-modularity/SKILL.md`.

### 3. Preserve Type Contracts
- `frontend/src/types/diplomacy.ts` must strictly mirror the models in `backend/domain/`.
- Whenever adding fields or modifying schemas, update both files concurrently.
- Always run `npx tsc --noEmit` before committing frontend modifications.

### 4. Run Comprehensive Verification
- **Backend Tests**: Run `python -m pytest backend/ -v` (must pass every suite under `backend/tests/`).
- **Frontend Verification**: Run `npm test` (Vitest) and `npm run build` (Vite + TypeScript) in `frontend/`.

### 5. Preserve Documentation & Code Integrity
- Retain all existing code comments, docstrings, and architectural explanations unless directly superseded by new logic.
- Do not produce stale or misleading documentation when authoring or refactoring features.

### 6. LLM-Driven Interactive E2E Verification Protocol
AI coding agents and contributors should run the **one relevant** interactive E2E scenario whenever touching the SVG map canvas (`GameMap.tsx`), tactical HUD/sidebars (`MacroSidebar.tsx`, `ToolsSidebar.tsx`), modal dialogs, or adjudication state flows. This includes backend changes to API responses, adjudication, phase flow, sandbox, validator or auth behavior, because the scenarios run against the real backend.
- **Workflow**:
  1. Run scenario: `python scripts/e2e_runner.py run <scenario_name>`.
  2. Inspect the generated step screenshots in `artifacts/e2e/<spec_file_name>/` (for example `artifacts/e2e/movement_and_orders/`) using multimodal vision (`read_file`).
  3. Verify visual sanity: ensure order vectors point to intended provinces, unit tokens and retreat rings render cleanly, and no console or page exceptions are logged in `summary.json`.
  4. **Always include after-screenshots**: Whenever a change touches visual UI, map rendering, sidebars, modals, or user-visible tactical behavior/diagnostics, **you must include after-screenshots** in the PR and task review. Use the step screenshots generated by the relevant E2E scenario in `artifacts/e2e/<scenario>/` or capture a targeted state with Playwright. Never submit a visual or behavioral change without visual proof, and always on both desktop and phone.
- **Keep it targeted.** Pick the single scenario that covers the change and look only at the screenshots for the affected steps. Skip E2E only when nothing a user can see or click could change (docs, comments, test-only changes, fully covered refactors, infra scripts, or internals such as persistence or security headers that leave responses unchanged). Reserve `run --all` for broad changes (shared layout, App.tsx state flow, map rendering), since it is slow and reading screenshots costs tokens.

### 7. Project Skills & Working Style
Reusable playbooks live in `.agents/skills/` (Claude Code loads them through the `.claude/skills` link described at the top of this file). Read the matching `SKILL.md` before starting that kind of work:

| Skill | Use when |
| :--- | :--- |
| `change-readiness` | Starting a GitHub issue, new feature, enhancement, refactor, or ambiguous request: decide whether it says enough to implement and settle open product/scope choices (recommendations first) before coding |
| `verify-change` | Finishing any change: picks the right pytest / tsc / vitest / build / E2E checks and the docs checklist |
| `codebase-modularity` | Adding, refactoring, or reviewing code to enforce file size ceilings and prevent monolithic files |
| `secrecy-review` | Adding or changing an endpoint, WebSocket message, broadcast, save path, sandbox or admin action (fog of war and seat authorization) |
| `frontend-change` | Editing the map, sidebars, top bar, modals, CSS, display settings or phone layout |
| `open-pr` | Committing, opening or updating a PR, or resolving conflicts on a stacked PR |
| `db-persistence` | Modifying Supabase persistence (`backend/storage/supabase.py`), database migrations, profile resolution, or lobby/game serialization |
| `supabase`, `supabase-postgres-best-practices` | Anything touching the database, RLS, migrations or Supabase Auth |
| `create-map` | Building or changing a Map Pack under `maps/`: GIS or hand-drawn borders, DATC validation and visual checks with `scripts/map_cli.py` |

Working rules for agents:
- **Fetch first.** `main` moves quickly. Run `git fetch origin` and base your work on `origin/main`. Read the code as it is now, not as your checkout last saw it.
- **Reproduce before fixing.** For a bug, write the failing test (backend: pytest, frontend: Vitest, UI: E2E scenario) first, then fix it.
- **Include after-screenshots for visual & behavior changes.** Reuse the relevant step images from `artifacts/e2e/<scenario>/` or capture one. Don't leave reviewers to guess what the new state looks like.
- **Test the adversary.** For any multiplayer feature, test with two players, where one tries to see or change the other's state.
- **A new path is a new leak.** Every response, broadcast, or save of a live match's state must go through `sanitize_game_state_for_viewer`. Fixes in #90, #91 and #101 were each for a path that skipped it.
- **Keep PRs single-topic** and say what you ran and what you could not run. Don't claim a check passed that you didn't run.
- **Record invariants you discover.** If a bug taught you a rule that isn't obvious from the code, add one bold **Invariant** line to the right subsection of section 4.
- **Grow the checks with the product.** If a change introduces a state or action no E2E step captures in a screenshot, extend the closest scenario (or add one) in the same PR so it does, on desktop and phone. Register a new scenario by adding the two `// @scenario` and `// @description` header comments (the runner discovers specs in `frontend/e2e/`). The steps are in `verify-change` section 6. Add a new test for every bug you fix.
- **Assert what the code does now.** When you remove a string, test id or element, delete the tests that check it is absent: they can never fail again. A negative assertion belongs only where the thing still exists in another state ("no Clear All in Hypothetical Mode", while it shows elsewhere), or where it guards a leak (a passcode, email, foreign order or anonymous author). Keep those even when the literal is test data.
- **Keep skills current.** If you learn a rule the skills or invariants don't state, or find one that is wrong, update the matching skill or section 4 in the same PR and say so in the PR description.
- **Never hardcode counts** (tests, endpoints, scenarios) in prose when a list will do. They go stale.
- **Don't commit generated output**: `artifacts/`, `.pr_body.md`, `.venv`, `node_modules`, `dist`.

### 8. Pull Request & Branch Protection Governance
- **Branch Protection on `main`**: Direct pushes to `main` are prohibited. All modifications must be submitted via pull request.
- **Mandatory Review**: PRs require at least 1 approving code review before merging (`required_approving_review_count: 1`). Pushing new commits automatically dismisses previous reviews.
- **CI Quality Gates**: PRs must pass `Backend Tests (Pytest)`, `Frontend Tests & Build Check` and `Dependency Licences` before they are eligible for merge. A new runtime dependency must carry a licence on the allowlist in `scripts/license_policy.json` (run `uv run python scripts/check_licenses.py check`; see [Dependency Licence Check](docs/guides/development.md#dependency-licence-check--third-party-notices)).
- **Squash & Merge & Auto-Delete**: Branches are squash-merged into `main` using PR titles and descriptions, and head branches are automatically deleted upon merge (`delete_branch_on_merge: true`).
- **Mandatory After-Screenshots**: Every PR that changes user-visible behavior, tactical diagnostics, map rendering, layout, or modals must include desktop and phone after-screenshots (from `artifacts/e2e/<scenario>/` or targeted captures) in the PR description or task summary.
- **PR Creation & Body Formatting Invariant (No Inline `--body`)**:
  - **NEVER** use inline `--body "..."` with multi-line or rich markdown in PowerShell. PowerShell interprets the backtick (`` ` ``) as an escape character (e.g., `` `b `` -> `\x08`, `` `f `` -> `\x0c`, `` `v `` -> `\x0b`) and expands `$variables`, corrupting code spans, file paths, and environment variable references into broken replacement characters and backslashes.
  - **ALWAYS** write the full PR description to a temporary file (e.g. `.pr_body.md` or a scratch markdown file) and dispatch GitHub CLI commands using `--body-file`:
    ```powershell
    gh pr create --title "<title>" --body-file "<path_to_body.md>"
    gh pr edit <pr-number> --body-file "<path_to_body.md>"
    ```
  - Clean up any local temporary body file immediately after execution.
