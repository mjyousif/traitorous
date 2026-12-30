# Backend Architecture (FastAPI)

The backend service is located in the `backend/` directory. It is built with **FastAPI** and **Pydantic**, providing a stateless-capable, high-speed tactical evaluation, DATC adjudication, Supabase PostgreSQL persistence, and multiplayer lobby management engine for Diplomacy 1901.

## Contents

- [Directory Structure](#directory-structure)
- [Technical Dependencies](#technical-dependencies)
- [Core Execution Flow](#core-execution-flow)
- [Running the Backend](#running-the-backend)
- [Running Backend Tests](#running-backend-tests)

---

## Directory Structure

```
backend/
├── main.py                  # FastAPI app instance, CORS/security headers, router inclusion
├── runtime_mode.py          # Single local-dev vs. hosted gate (is_hosted, is_local_dev, guest_seats_allowed)
├── features.py              # Runtime feature flags read from env vars (fail-closed defaults) & DMCA agent config
├── telemetry.py             # Structured JSON telemetry emitter & /api/* endpoint timing middleware
├── api/                     # Domain-partitioned FastAPI routers (account, admin*, client_errors, draws, features, games, history, internal, lobby, maps, notifications, notification_feed, orders, participants, press, sandbox, search, seats, stats, studio, turns, users, waiting_room, websocket)
├── domain/                  # Pydantic models (board, orders, issues, game state, map_pack, map_look, map_skins, studio, press, stats, global_stats, game_record, profile, search, request/WS DTOs)
├── engine/                  # Pure rules & simulation (phase timer, campaign stats, game over and draws, order/default helpers); reads only domain and the map_store port
│   ├── adjudicator/         # Turn adjudication: asks the rules engine to play a phase and words the result, one module per phase
│   ├── godip/               # Client of the rules engine, the `godip-bridge` Go program
│   ├── validator/           # Pre-flight tactical blunder & legality checker (Movement, Retreats, Builds)
│   ├── reachability/        # Authoritative move, convoy chain, and support options per unit
│   └── topology/            # Per-map immutable BoardTopology and graph rules
├── services/                # Orchestration over engine + storage + ws: turn lifecycle, readiness, order, turn and draw request guards, search, profiles, map pack validation, turn emails and notification-bell notices (`notifications/`)
├── storage/                 # In-memory room store, phase history, MapStore (local / Supabase), lobby queries, press and read cursors, game results, profiles, turn-email settings and log, Supabase PostgREST persistence
├── security/                # JWT verification, viewer secrecy masking, creator check, passcode limits, press authorization, map asset sanitizing
├── scenarios/               # Historical scenario presets & multiplayer lobby seeding
├── ws/                      # Thread-safe WebSocket connection tracking & broadcast dispatch
├── tests/                   # pytest suites, laid out as described in "Running Backend Tests"
│   ├── unit/                # One module at a time, mirroring the packages (unit/engine/adjudicator/, ...)
│   └── integration/         # The app through HTTP and the game socket (integration/api/, ...)
```

---

## Technical Dependencies

Runtime packages are listed in the root `pyproject.toml` (`[project].dependencies`), each capped below its next major version; pytest and Ruff are in its `dev` dependency group. `uv.lock` pins everything with hashes. `uv sync` installs the lot for development and tests; the Docker image runs `uv sync --locked --no-dev` (see [Changing Python dependencies](../guides/development.md#changing-python-dependencies)).

The rules of the game come from [`zond/godip`](https://github.com/zond/godip), a Go library. `godip-bridge/` at the top of the repository wraps it in a small program that the backend starts itself, so the backend needs that program built (`python scripts/build_bridge.py`, which needs Go) but no other service. See [The `godip-bridge` Program](adjudicator.md#2-the-godip-bridge-program).

---

## Core Execution Flow

Every mutating route follows the same shape: authorize, change the game in memory, then hand the game to `publish_game_state` (`services/turn_service.py`), which refreshes the derived fields, bumps `state_revision`, syncs the summary, and schedules the save and the broadcasts as `BackgroundTasks` so the response is not held up.

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant G as saved_sandbox_guard<br/>(router dependency)
    participant R as api/orders.py<br/>POST /api/order
    participant S as storage.store<br/>GAMES[game_id]
    participant T as publish_game_state
    participant V as engine.validator
    participant A as engine.adjudicator
    participant DB as storage.supabase
    participant WS as ws.connection_manager

    C->>G: request (+ Bearer token, ?game_id)
    G->>R: owner check passed
    R->>S: resolve_game(game_id)
    R->>R: verify_power_authorization (caller holds the seat)
    R->>S: write the order into game.orders
    R->>T: publish_game_state(game, bump_revision=True)
    T->>T: state_revision += 1
    T->>V: validate_orders → ValidationIssue[]
    T->>A: adjudicate_turn (preview) → SimulationResult
    T->>S: sync_summary(game_id)
    T-->>DB: background: persist_game (write-through)
    T-->>WS: background: broadcast_game_update<br/>(one masked state per viewing power)
    R-->>C: sanitize_game_state_for_viewer(game, power)
```

Turn resolution (`POST /api/adjudicate`, a deadline, or everyone finalizing) goes through `execute_adjudication` instead; see [Adjudication Engine](adjudicator.md).

```mermaid
flowchart LR
    main["main.py<br/>assembler"] --> api["api/*<br/>routers"]
    api --> security["security/*<br/>auth · secrecy · passcode · press"]
    api --> services["services/*<br/>turn_service · readiness · order/draw guards"]
    api --> engine["engine/*<br/>adjudicator · validator · reachability · stats · draws"]
    api --> storage["storage/*<br/>store · phases · press · supabase"]
    services --> engine
    services --> storage
    services --> ws["ws/<br/>connection_manager"]
    api --> ws
    engine --> domain["domain/*<br/>Pydantic models"]
    engine --> topology["engine/topology<br/>BoardTopology per map"]
    topology -->|map_store port only| storage
    storage --> domain
    security --> domain
    engine -.->|"engine/godip<br/>JSON over stdin and stdout"| bridge[["godip-bridge<br/>(Go, zond/godip)"]]
    storage -.->|PostgREST| supa[("Supabase Postgres")]
```

### In-Memory State & Supabase Persistence

The backend maintains active match sessions in scoped memory dictionaries acting as an L1 fast-access cache in `backend/storage/store.py`:
- `GAMES: Dict[str, GameState]`: Live game states keyed by `game_id`.
- `SANDBOX_CHECKPOINTS: Dict[str, Optional[GameState]]`: Checkpoints stored when entering Sandbox mode.
- `GAME_HISTORY: Dict[str, List[GameState]]` (in `storage/phases.py`, re-exported by `store.py`): resolved phase snapshots, for the turn selector, stats and creator rollback. Loaded lazily from `public.game_phases` the first time a cold-started game's history is needed.
- `SANDBOX_HISTORY_CHECKPOINTS`, `SANDBOX_BRANCHES`: a solo or saved sandbox's real history while Hypothetical Mode is on, and the hypothetical branch kept for re-entry on the same turn.
- `PRIVATE_SANDBOX_TURNS: Dict[str, Tuple[str, int, str]]`: the live `(season, year, phase)` each private copy belongs to, so it is erased when the match moves on.
- `GAME_PASSCODES: Dict[str, str]`: private match passcodes, never part of a summary.
- `ADJUDICATION_LOCKS`: one lock per game so a phase resolves once.
- `GAME_SUMMARIES: Dict[str, MultiplayerGameSummary]`: Room registry for match browser and lobby display.
- `PRIVATE_SANDBOXES: Dict[str, Tuple[str, Power]]`: Private what-if copies of multiplayer matches, as sandbox id -> (match id, the player's power). The copies themselves live in `GAMES`.
- `UNSAVED_GAMES: Set[str]`: Games whose newest state is not confirmed saved, so Supabase may have no row for them yet.
- `SAVES_RUNNING: Dict[str, bool]`: Games with a save running, and whether that save must repeat because the game changed during it.
- `HISTORY_UNSAVED: Set[str]` (`storage/phases.py`): Games with phase appends, updates or truncations not yet flushed to `public.game_phases`.
- `GAME_PRESS: Dict[str, List[PressMessage]]` (in `storage/press.py`, re-exported by `store.py`): Each match's press (chat), oldest first, kept outside `GameState` so it is never broadcast with the board, copied into a snapshot or sandbox, or undone by a rollback. `PRESS_UNSAVED` marks games whose press is not confirmed saved. Per-seat read cursors (`GAME_PRESS_CURSORS`, `PRESS_CURSORS_UNSAVED`) live in `storage/press_cursors.py`.

When `SUPABASE_URL` and the service role key (`SUPABASE_SERVICE_ROLE_KEY`, or `SUPABASE_KEY` holding the service role key) are configured, the backend automatically operates a **read-through / write-through** persistence layer via [`backend/storage/supabase.py`](../../backend/storage/supabase.py):
- On state mutation, the game state (JSONB `game_state`) and the summary's fields (normalized columns plus `public.game_participants` rows) and passcode are upserted into `public.multiplayer_games` (keyed by `room_code`), then the seats are synced to `public.game_participants` (`sync_participants_to_db`, calling the `sync_game_participants` RPC). Only one save runs per game, so an older write cannot land after a newer one, and a change made during a save is written when that save repeats.
- On container cold start (such as Google Cloud Run scale-to-zero wakeups), any request for a game absent from RAM is transparently fetched and restored from Supabase.
- Memory is authoritative for a loaded game. `GET /api/games` uses Supabase only to pick up games this process has not loaded and to drop games deleted from Supabase, never to replace a loaded game.
- A failed read raises `SupabaseUnavailable`, so it is never mistaken for a missing game. The lobby falls back to memory, and a game that cannot be loaded answers `503`, not `404`. A game is only treated as deleted when a read succeeded without it and it is not in `UNSAVED_GAMES`.
- Resolved phases live one row each in `public.game_phases` (`storage/phases.py`). A turn appends one row, an Admin edit upserts one, and a rollback deletes the trailing rows, so an order click writes no history at all. A cold-started game lists its turns from index-only metadata and fetches a snapshot only when it is opened. Snapshots leave out previews and diagnostics, which are recomputed.
- The lobby reads only `LOBBY_COLUMNS` (metadata, participants, and the computed `has_passcode` and `board_preview`), so a refresh downloads no game states.
- Each process keeps its own copy of a loaded game, so running several instances against one database lets them overwrite each other's turns. Every deploy path therefore sets a maximum of one instance.
- Press is saved by `storage/press.py` in its own tables (`press_threads`, `press_thread_members`, `press_messages`), appending only the messages past the last saved `seq`, so a game save and a press save cannot overwrite each other. It is read the first time a game's press is asked for; a failed read raises `SupabaseUnavailable` (a `503`), because treating it as empty would let the next message be numbered over the saved press. Memory keeps at most `MAX_PRESS_MESSAGES` per game. Per-seat read marks are in `public.press_read_cursors` (`storage/press_cursors.py`).
- A finished game's stats record goes to `public.game_results` / `public.game_power_results` (`storage/game_results.py`), flushed after the game row.
- Turn-email settings live in `public.notification_settings` (`storage/notifications.py`), and `public.notifications` is the record that stops a turn being emailed twice; without Supabase the settings stay in memory and no email is sent.
- Notification-bell notices live in `public.notifications` (`storage/notification_feed.py`); without Supabase they stay in memory.
- If credentials are not supplied (e.g. offline local development), the server gracefully falls back to ephemeral in-memory mode.
- The anon key never enables persistence. RLS on `multiplayer_games` allows only `service_role`, so with the anon key every read would succeed with zero rows and the lobby would drop every saved game. `get_supabase_key` refuses a key that equals `VITE_SUPABASE_ANON_KEY` or `SUPABASE_ANON_KEY`, a `sb_publishable_` key, or a JWT whose `role` claim is not `service_role`, and logs an error once. A missing key with `SUPABASE_URL` set is logged the same way.

---

## Running the Backend

### Using the Python Quickstart
```bash
python scripts/quickstart.py --backend-only
```

### Manual Execution with Uvicorn
Activate the virtual environment and start Uvicorn directly from the `backend/` directory:
The virtual environment is `.venv/` at the repository root, made by `uv sync`. Run Uvicorn from `backend/` through it:
```bash
uv sync
uv run python scripts/build_bridge.py
cd backend
uv run uvicorn main:app --reload --host 127.0.0.1 --port 8000
```

Unlike the launchers, this does not set `ALLOW_INSECURE_DEV_AUTH=true`, so a local demo sign-in gets a `401`. See [Local Demo Sign-In](../guides/development.md#local-demo-sign-in).

### Interactive OpenAPI Documentation
Once running locally, OpenAPI documentation is automatically served by Swagger UI at (a hosted server, on Cloud Run or under `ENVIRONMENT=production`, does not serve `/docs`, `/redoc` or `/openapi.json`):
- [http://127.0.0.1:8000/docs](http://127.0.0.1:8000/docs)
- [http://127.0.0.1:8000/redoc](http://127.0.0.1:8000/redoc)

---

## Running Backend Tests

Tests live in `backend/tests/` and follow the code they cover:
- `tests/unit/` tests one module directly and mirrors its package: `tests/unit/engine/adjudicator/test_movement.py` covers `engine/adjudicator/movement.py`, and `tests/unit/engine/test_phase_timer.py` covers `engine/phase_timer.py`.
- `tests/integration/` drives the FastAPI app through `TestClient` and the game socket. API flows go under `tests/integration/api/`, grouped by router or feature (the turn clock's are in `tests/integration/api/turn_clock/`).
- Fixtures shared by a folder go in its `conftest.py`, plain helpers in a `helpers.py` next to the tests that use them. Every test folder is a package (`__init__.py`), because file names repeat across packages (`test_retreats.py` exists for both the adjudicator and the validator).
- `tests/unit/test_layering.py` guards which way packages import (`domain` <- `engine` <- `storage` / `security` / `ws` / `scenarios` <- `services` <- `api`), counting imports inside functions. `engine/` may reach outside `domain/` only through `storage.map_store`; a helper that reads the store or raises `HTTPException` goes in `services/`.
- `tests/unit/test_migrations.py` guards `supabase/migrations/`: every file is named `<14-digit version>_<name>.sql` and no two share a version, because the Supabase CLI rejects a repeated version. A migration must stay safe to run twice, since CI applies them twice and the deploy re-runs every file each time. Never rename an applied migration to a version that moves it later in the order; pick one that keeps the order.
- The live PostgREST tests (`tests/integration/storage/test_postgrest_live*.py`) skip unless `TEST_POSTGREST_URL` points at a PostgREST over the migrated schema, with `TEST_POSTGREST_JWT_SECRET` set to that PostgREST's JWT secret. CI's `test-migrations` job runs them against Postgres and PostgREST service containers.
- A match created through `POST /api/games` starts in its waiting room (`pregame`) and needs the host's Start before any turn action. Most tests predate that and play a match at once, so the autouse fixture `skip_the_waiting_room` (`tests/conftest.py`) creates their matches `waiting`, as before. A test of the waiting room itself is marked `@pytest.mark.waiting_room` (registered in `pyproject.toml`) and gets the real start. E2E specs press Start through the API after their players join (`createMatch` in `frontend/e2e/match.ts`).
- Every test file passes on its own (`python -m pytest backend/tests/path/to/test_file.py`), not only in the full run. A test that needs seeded lobbies or a fresh board sets them up itself: the `sandbox_id` fixture (`tests/conftest.py`) seeds a throwaway Spring 1901 sandbox, since there is no default game to fall back on.

Run all tests from the repository root. They play on the real rules engine, so build it first:
```bash
python scripts/build_bridge.py
python -m pytest backend/ -v
```

The rules engine has its own tests: `go test ./...` in `godip-bridge/`. `tests/unit/engine/test_godip_parity.py` checks that every order the app offers, or accepts without an error, is one the engine plays, and the other way round.
