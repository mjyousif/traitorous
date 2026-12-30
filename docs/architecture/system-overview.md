# System Overview & Architecture

**Traitorous** is a server-authoritative, real-time tactical workspace for *Diplomacy*, on the standard 7-player map or any other map pack. It pairs a lightweight Python backend and a deterministic rules engine ([godip](https://github.com/zond/godip), in Go) with an interactive, vectorized React client, a Supabase Auth/PostgreSQL persistence layer, and scale-to-zero Google Cloud Run hosting.

## Contents

- [Architectural Principles](#architectural-principles)
- [High-Level Topology](#high-level-topology)
- [State Synchronization Flow](#state-synchronization-flow)
- [Sandbox Checkpointing Workflow](#sandbox-checkpointing-workflow)

---

## Architectural Principles

1. **Stateless-Capable Adjudication with PostgreSQL Persistence**:
   - The adjudication engine treats each resolution step as a pure functional transition:
     $$\text{State}_{t+1} = \text{Adjudicate}(\text{State}_t, \text{Orders}_t)$$
   - The rules come from the Go library `zond/godip`, checked against the official DATC test cases. The backend runs it as a child process, `godip-bridge`, in the same container (see [Adjudication Engine](../backend/adjudicator.md)).
   - When configured, every change to a game is persisted to Supabase PostgreSQL (`public.multiplayer_games` and its normalized child tables; see [Database](database.md)), while memory stays authoritative for every loaded game.
   - Survives Cloud Run container scale-to-zero teardown and single-instance restarts with zero state loss (Cloud Run runs with `max_instance_count = 1`; see [Runtime & Infrastructure Model](runtime-and-infrastructure.md)).

2. **Server-Authoritative Rules, Responsive Client**:
   - The server computes validation issues, each unit's legal moves (`unit_options`) and the adjudication preview, and sends them with the `GameState`. The client draws them and applies an order optimistically while the request is in flight.
   - Live WebSocket synchronization connects commanders in the same match room or lobby.

3. **Zero Idle Cloud Spend**:
   - Unified single-container architecture deployed on Google Cloud Run with `--min-instances 0` allows the server to scale completely to zero when inactive, avoiding persistent database or compute fees.

---

## High-Level Topology

For detailed Mermaid diagrams, see [Database Setup & Row-Level Security](database.md) and [Service Interactions & Frontend Communication](service-interactions.md).

```mermaid
flowchart TB
    subgraph Client["BROWSER CLIENT (React 19 + TypeScript + Vite)"]
        Map["GameMap.tsx (SVG Geometry, Pan/Zoom, Order Arrows)"]
        Sidebar["MacroSidebar & ToolsSidebar (Order Editors, Press, Standings)"]
        Modals["Modals & Lobby (AuthModal, LobbyView, SaveSandboxModal, SurrenderModal)"]
        Map <-->|"Local State (App.tsx & Hooks)"| Sidebar
    end

    subgraph Backend["FASTAPI BACKEND (:8000 / Cloud Run)"]
        Main["main.py (Assembler) & api/* Domain Routers + WebSockets"]
        Validator["validator/ (Legality & Blunder Checks)"]
        Adjudicator["adjudicator/ (Turn Resolution & Simulation)"]
        Bridge[["godip-bridge (Rules Engine, Go child process)"]]
        Storage["storage/ (L1 Store & supabase.py PostgREST)"]
        Topology["topology/ (map pack provinces, coasts, centers)"]

        Main --> Validator
        Main --> Adjudicator
        Main --> Storage
        Validator --> Topology
        Adjudicator --> Topology
        Adjudicator <-->|"JSON lines, stdin/stdout"| Bridge
    end

    subgraph Supabase["SUPABASE (Auth & PostgreSQL)"]
        SupaAuth["Supabase Auth (Email, magic link, passkeys, Google/Discord OAuth)"]
        SupaDB["PostgreSQL (profiles, multiplayer_games and child tables, RLS)"]
    end

    Client <-->|"JSON REST /api/* & WebSocket /ws/*"| Main
    Client <-->|"Auth SDK (JWT Session)"| SupaAuth
    Storage <-->|"HTTPS PostgREST (service_role)"| SupaDB
```

---

## State Synchronization Flow

The game client communicates with the server via scoped HTTP JSON endpoints:

```mermaid
sequenceDiagram
    participant U as User Action
    participant C as Client (App / Hooks)
    participant API as POST /api/order?game_id={id}
    participant Mem as GAMES[game_id]
    participant Eng as validator + adjudicator
    participant BG as Background (DB + WS)

    U->>C: Move / support / convoy unit
    C->>API: Order + Bearer JWT
    API->>Mem: Update order in GAMES[game_id].orders
    API->>Eng: refresh_diagnostics_and_simulation()
    Eng-->>API: ValidationIssue[] + preview SimulationResult
    API-->>C: GameState (sanitized for caller)
    API--)BG: persist_game() to Supabase
    API--)BG: broadcast per-viewer masked GameState
    C->>C: applyServerState(st)
    Note over C: Updates units, orders, issues, SVG arrows & markers
```

---

## Sandbox Checkpointing Workflow

Hypothetical Mode lets commanders play out multi-power and multi-turn "what-if" branches without affecting real game state. A multiplayer match is shared, so each player works on an ephemeral private branch:

1. **Enter**: `POST /api/sandbox/enter?game_id={match}` creates (or resumes, if still on the same live turn) a private copy under its own `sbx_` game id in `PRIVATE_SANDBOXES` (`PRIVATE_SANDBOX_TURNS`), with every other power on default orders so it cannot reveal their plans. The live match is not touched.
2. **Explore & Step Turns Forward**: Order drafts, power switching, simulations, and `POST /api/adjudicate` turn steps use the `sbx_` id. The branch is private to that seat (`saved_sandbox_guard` rejects other callers with `403`), never saved or listed, and the real match carries on independently.
3. **Exit & Turn-End Cleanup**: `POST /api/sandbox/exit?game_id={sbx id}` returns the real match with the player's real orders untouched (never carrying hypothetical orders back to the real match). The `sbx_` branch stays available to re-enter during the same live turn (unless the seat is vacated) and is erased by `clear_ephemeral_sandboxes_for` once the live turn resolves or is reset by an admin.

A solo or saved sandbox has one player, so it stays on its own game id:

1. **Enter Sandbox (`POST /api/sandbox/enter?game_id={id}`)**:
   - The backend checkpoints `GAMES[game_id]` and `GAME_HISTORY[game_id]` in `SANDBOX_CHECKPOINTS[game_id]` / `SANDBOX_HISTORY_CHECKPOINTS[game_id]`, and restores `SANDBOX_BRANCHES[game_id]` if the real board is still on the same turn.
2. **Hypothetical Exploration**:
   - The commander can switch perspectives to any Great Power, plot hypothetical moves, toggle between `All Moves` and `Selected Nation`, and step hypothetical turns forward via `POST /api/adjudicate`.
3. **Exit Sandbox (`POST /api/sandbox/exit?game_id={id}`)**:
   - The hypothetical branch is stashed in `SANDBOX_BRANCHES[game_id]` and the pre-sandbox checkpoint and real turn history are restored unchanged.
   - The cleaned real state is persisted back to Supabase PostgreSQL, and `SANDBOX_BRANCHES[game_id]` clears whenever a real turn resolves or a scenario resets.
