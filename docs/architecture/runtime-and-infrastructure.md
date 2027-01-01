# Runtime & Infrastructure Model

Traitorous runs as a single-container FastAPI + static React service on Google Cloud Run (`min_instance_count = 0`, `max_instance_count = 1`). Because active game state and WebSocket rooms live in process memory while durable state lives in Supabase PostgreSQL, the runtime model directly shapes how games load, how WebSockets stay alive, and how phase deadlines expire without a background scheduler.

## Contents

- [Single-Instance Scale-to-Zero Model](#single-instance-scale-to-zero-model)
- [The Rules Engine Process](#the-rules-engine-process)
- [Cold Starts, Startup Hydration, and Lazy Loading](#cold-starts-startup-hydration-and-lazy-loading)
- [Why No Background Timer Runs (Phase Clock & Cloud Run)](#why-no-background-timer-runs-phase-clock--cloud-run)
- [WebSocket Heartbeats and Request Timeouts](#websocket-heartbeats-and-request-timeouts)
- [Deployment & Infrastructure Automation](#deployment--infrastructure-automation)
- [Related Docs](#related-docs)

---

## Single-Instance Scale-to-Zero Model

Google Cloud Run provisions the unified container with `min_instance_count = 0` and `max_instance_count = 1` ([`terraform/main.tf`](../../terraform/main.tf)):

- **Zero idle spend (`min_instance_count = 0`, `cpu_idle = true`)**: When no HTTP requests or WebSocket connections are active, Cloud Run scales the service down to zero containers and bills nothing. CPU is allocated only during active requests or open connections.
- **Single active instance (`max_instance_count = 1`)**: Active `GameState` objects, turn history, passcodes, and WebSocket room subscriptions live in process memory (`GAMES`, `GAME_HISTORY`, `ConnectionManager`). Running multiple concurrent containers against one Supabase database would let two instances mutate and overwrite the same game's JSONB row without seeing each other's in-memory state or WebSocket broadcasts.
- **Capacity guard**: To keep memory bounded inside the 512 MiB container (`memory = "512Mi"`), the in-memory store caps loaded games (`MAX_ACTIVE_GAMES = 250`). When persistence is enabled, `check_game_capacity()` LRU-unloads idle persisted games with zero open WebSockets and no unsaved writes via `unload_game_state()` (keeping `GAME_SUMMARIES` intact for the lobby); it only evicts ephemeral private sandboxes and returns HTTP 429 if every loaded slot is actively connected or unsaved. Per-user creation limits (`backend/security/game_limits.py`) and WebSocket connection/message limits (`backend/security/ws_limits.py`) prevent one account or IP from exhausting capacity. The open-games cap counts every hosted match that is not completed, including a started one that dropped below two players.
- **Request slots (`max_instance_request_concurrency = 1000`)**: Cloud Run counts an open WebSocket as one request for as long as it stays open, so sockets and HTTP requests share the instance's concurrency (80 unless set, 1000 at most). `MAX_WS_CONNECTIONS_GLOBAL` stays below it so HTTP requests always have slots left. The value is set in both `terraform/main.tf` and the deploy job in `.github/workflows/ci.yml`; keep them equal. An idle lobby socket measured about 80 KiB of memory, and about 160 KiB after receiving a large message, so a full set of sockets fits the 512 MiB container.

---

## The Rules Engine Process

The rules of the game run in `godip-bridge`, a static Go program in the same container ([what it does](../backend/adjudicator.md#2-the-godip-bridge-program)). It is a child process of the backend, not a sidecar or a second service, so Cloud Run and Terraform know nothing about it:

- **Started when first needed**: The backend launches it for its first question and keeps it for the next ones. That takes a few milliseconds, so a cold start does not wait for it.
- **No port, no thread**: The two talk over the program's standard input and output, one line of JSON each way, one question at a time behind a lock. The program works only while a request waits for its answer, which is when Cloud Run grants CPU.
- **Nothing to lose**: Every question carries the whole map and board, so if the program dies, the backend starts another and asks again. When the backend stops, the program's input closes and it ends by itself.
- **Small**: Measured under Cloud Run's limits (one CPU, 512 MiB), the whole container stays below 100 MiB and answers a request that resolves a turn in about 10 ms.

---

## Cold Starts, Startup Hydration, and Lazy Loading

When a container starts (cold start), Cloud Run applies `startup_cpu_boost = true` to accelerate FastAPI boot, then runs the application lifespan hook ([`backend/main.py`](../../backend/main.py)):

1. **Startup hydration (lightweight)**: If Supabase persistence is enabled, the server loads `PROFILE_NAMES` and all `GAME_SUMMARIES` (lightweight lobby metadata and board previews, without full `GameState` or `GAME_HISTORY`).
2. **Lazy game loading**: Individual full `GameState`, `GAME_HISTORY`, and passcodes are **not** loaded on boot. They are loaded on demand by `resolve_game()` on HTTP requests (and directly via `load_game_from_db()` on `/ws/games/{game_id}` connects), then cached in `GAMES` for subsequent requests.
3. **Graceful shutdown flush**: On container shutdown, the lifespan `finally` block attempts to flush any game still marked in `UNSAVED_GAMES` to Supabase before closing the HTTP client.

```mermaid
sequenceDiagram
    participant Client
    participant CloudRun as Cloud Run (0 -> 1 instance)
    participant Store as In-Memory Store (GAMES)
    participant DB as Supabase PostgreSQL

    Note over CloudRun: Scaled to 0 (no active traffic)
    Client->>CloudRun: GET /api/game?game_id=abc123
    CloudRun->>DB: Startup: load PROFILE_NAMES & GAME_SUMMARIES
    DB-->>CloudRun: Lobby metadata only
    CloudRun->>Store: resolve_game("abc123") -> cache miss
    Store->>DB: load_game_from_db("abc123")
    DB-->>Store: state, summary, history, passcode
    Store->>Store: Rebuild derived unit_options
    Store-->>Client: Sanitized GameState
```

---

## Why No Background Timer Runs (Phase Clock & Cloud Run)

Cloud Run with `cpu_idle = true` and `min_instance_count = 0` only grants CPU while a request or WebSocket connection is active. A server-side `asyncio` sleep loop waiting for a 20-minute or multi-day deadline would be throttled or killed when the container scales to zero.

Instead, the phase clock is **purely timestamp-driven and externally/request-evaluated**:

- **Absolute UTC timestamps**: `PhaseTimer.deadline` stores an absolute UTC epoch timestamp (`now + seconds`), never a ticking countdown. Active multiplayer matches persist `next_timer_at` (for both `running` and `voting` stages) alongside `deadline` (`running` only, for lobby cards) on `public.multiplayer_games` with a partial index (`idx_multiplayer_games_active_timer`).
- **Client-driven fast path**: When a client's `PhaseTimerWidget` counts down to zero, it sends `{"type": "refresh"}` over the WebSocket, running `tick_timer(game)` immediately. `GET /api/game` and WebSocket connect also run `tick_timer(game)`.
- **Offline DB-gated wake path (`pg_cron` + `pg_net` -> `POST /api/internal/tick-deadlines`)**: When all players close their tabs and Cloud Run scales to zero, a 1-minute Supabase `pg_cron` job runs `private.dispatch_overdue_deadlines()`. It performs an index-only `EXISTS` check on `public.multiplayer_games.next_timer_at <= now()` and **only** calls `net.http_post` (with a 30s timeout and Vault-stored `Bearer` token `internal_tick_secret` targeting `tick_endpoint_url`) when at least one active match is overdue—keeping Cloud Run at `$0` idle when no games are overdue. `POST /api/internal/tick-deadlines` lazy-loads each overdue match (~15 KB), runs `tick_timer` under `adjudication_lock`, persists the new state and `game_phases` row, unloads cold state if zero WebSockets are connected (preserving `GAME_SUMMARIES`), and returns aggregate counts only.
- **Turn emails ride the same request**: a resolution reached by either path emails the players of a long match before the request returns (`services/notifications/adjudication.py`), Amazon SESv2 HTTPS calls with a 10 s timeout. It is awaited rather than handed to a background task, because Cloud Run grants no CPU once the response is sent. A failure is logged and the turn stands ([Turn Emails](../features/notifications-and-sound.md#turn-emails)).
- **Nightly draft reaper (`pg_cron`, `reap-stale-drafts`)**: Once a day at 03:17 UTC, `public.reap_stale_drafts()` deletes unsaved draft sandboxes past their retention window (30 days for a guest's, 90 for a signed-in player's) entirely inside Postgres, so it never wakes Cloud Run. See [Draft Retention](consistency-and-persistence.md#draft-retention).

```mermaid
flowchart LR
    A["Phase starts / Vote closes"] -->|"Stores absolute epoch + next_timer_at"| B["Postgres multiplayer_games"]
    B -->|"Container may scale to 0"| C["No in-process timer loop"]
    C -->|"Client reaches 0s / reconnects"| D["WS connect / refresh / GET /api/game"]
    C -->|"Every 1 min (only if overdue row exists)"| I["pg_cron + pg_net -> POST /api/internal/tick-deadlines"]
    D -->|"tick_timer(game)"| E{"time.time() >= deadline?"}
    I -->|"tick_timer(game)"| E
    E -->|"Yes (Running)"| F["Adjudicate turn & persist"]
    E -->|"Yes (Voting)"| G["Close vote & start clock / pause"]
    E -->|"No"| H["Resend current state"]
```

---

## WebSocket Heartbeats and Request Timeouts

Cloud Run's request timeout is configured to `timeout = "3600s"` (60 minutes) in [`terraform/main.tf`](../../terraform/main.tf), allowing long-lived WebSocket sessions without premature proxy drops:

- **25-second client heartbeat**: Every connected WebSocket client sends `{"type": "ping"}` every 25 seconds. This keeps intermediate proxies and Cloud Run's HTTP/2 or WebSocket connection alive, and keeps the single instance warm while commanders are actively in a match.
- **Reconnection on 60-minute boundary**: If a socket hits Cloud Run's 3600-second maximum request lifetime or experiences a network drop, the client reconnects using exponential backoff with equal jitter (`1s` base, capped at `30s`, reset on `onopen`) to prevent synchronized reconnect bursts when the instance restarts, re-authenticates via the first-message `auth` handshake, and receives the latest authoritative state (including any timer expiry checked on connect).

---

## Deployment & Infrastructure Automation

Infrastructure is provisioned declaratively in `terraform/` and deployed via GitHub Actions (`.github/workflows/ci.yml`). Every deploy target enforces `--max-instances 1` (or `max_instance_count = 1`) and routes structured JSON stdout logs into Cloud Logging log-based metrics and Cloud Monitoring dashboards. Experimental features such as the Map Creator Studio can be toggled at runtime on Cloud Run without rebuilding the container via `ENABLE_MAP_STUDIO` (see [Runtime Feature Flags](feature-flags.md)).

**Invariant**: The live site always runs a public commit. The version badge is the AGPL-3.0 section 13 source offer, so every build is stamped with the commit it came from (`github.sha` in `.github/workflows/ci.yml`).

**Invariant**: The site installs as an app (`frontend/public/manifest.webmanifest`, see [Brand Mark & Favicon Assets](../frontend/styling-and-themes.md#brand-mark--favicon-assets)) but registers no caching service worker, so every launch loads the current build from Cloud Run and never runs a stale bundle against a newer API. A future push-only worker must not cache the app shell. The SPA route serves `.webmanifest` as `application/manifest+json` (`backend/api/static_paths.py` registers the type, since the slim Python image has no system MIME table).

---

## Related Docs

- [Consistency & Persistence](consistency-and-persistence.md)
- [Runtime Feature Flags](feature-flags.md)
- [Turn Clock Feature](../features/turn-clock.md)
- [Google Cloud Serverless Deployment Blueprint](../guides/google-cloud-deployment.md)
- [Observability & Dashboards](../guides/observability-and-dashboards.md)
