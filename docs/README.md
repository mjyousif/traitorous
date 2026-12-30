# Traitorous — Technical Documentation

Technical documentation for **Traitorous**, a server-authoritative, real-time tactical adjudicator and multiplayer web application for standard 1901 Diplomacy.

## Contents

- [Documentation Structure](#documentation-structure)
- [1. System Architecture & Cross-Cutting Design](#1-system-architecture--cross-cutting-design)
- [2. Features & User Workflows](#2-features--user-workflows)
- [3. Backend Engine (FastAPI & Python)](#3-backend-engine-fastapi--python)
- [4. Frontend Application (React 19, TypeScript, Vite)](#4-frontend-application-react-19-typescript-vite)
- [5. Guides & References](#5-guides--references)
- [Technology Stack Summary](#technology-stack-summary)

---

## Documentation Structure

```
docs/
├── README.md                              # Documentation index & architectural roadmap
├── architecture/
│   ├── system-overview.md                 # Full-stack architecture, design principles & state sync
│   ├── runtime-and-infrastructure.md      # Cloud Run scale-to-zero, single-instance model, lazy loading & clock/timeouts
│   ├── map-studio-world-crop.md           # How Map Studio crops a map from the world, draws borders & what it saves
│   ├── feature-flags.md                   # Runtime feature flags (ENABLE_MAP_STUDIO, ENABLE_AERO_THEME), /api/features, 404 guards & toggling
│   ├── consistency-and-persistence.md     # L1 cache, write-through persistence, state_revision & atomic edits
│   ├── secrecy-and-authorization.md       # Order masking, WS auth handshake, press visibility & seat authorization
│   ├── identity-and-auth.md               # Supabase JWTs, guest/demo sign-in, profiles & private passcodes
│   ├── database.md                        # Supabase PostgreSQL schema (ER) & RLS boundaries
│   ├── service-interactions.md            # Frontend-to-services topology, WS/HTTP flows & SPA routing
│   ├── data-models.md                     # Shared types, data contracts, schemas & serialization
│   └── map-agnostic-engine.md             # Custom maps, MapDefinition, BoardTopology & style separation roadmap
├── features/
│   ├── README.md                          # Feature index: site map, a match's life & how to write a feature page
│   ├── lobby-browse-and-filtering.md      # Public browser, paging/filters, My Games, Featured Hero & MiniMap
│   ├── orders-and-finalizing.md           # Giving orders on the map & panel, diagnostics, Finalize & auto-resolve
│   ├── turn-clock.md                      # Movement voting, fixed phases, extensions, pause & deadline enforcement
│   ├── press-and-diplomacy.md             # Public/private threads, anonymous press, move suggestions & unread state
│   ├── sandbox-and-hypothetical-mode.md   # Sandboxes, private sbx_* branches, checkpoints, AI & exports
│   ├── openings.md                        # Spring 1901 book openings: list, map preview & Use these orders
│   ├── admin-and-creator-controls.md      # Rollback, set-turn, atomic board-edit, audit log & authorization
│   ├── spectating.md                      # Read-only match viewing, claim-seat transition & public press
│   ├── surrender-and-civil-disorder.md    # Surrender, leaving a match, empty seats, Civil Disorder & coming back
│   ├── game-over-and-history.md           # Victory, surrender, full-campaign history, past-turn view & ownership log
│   ├── campaign-stats-and-awards.md       # War Ledger metrics, SC timeline, diplomatic support matrix & awards
│   ├── search-and-profiles.md             # Cmd+K global search, privacy rules, career stats & player profiles
│   ├── game-stats.md                      # Public /stats page: country results, common moves, hot spots, alliances
│   ├── sign-in-and-account-settings.md    # Sign-in methods, usernames, portraits, passkeys & Account Settings
│   ├── account-deletion.md                # Self-service Delete Account: what happens to seats, games, logs & stats
│   ├── privacy-policy.md                  # Public /privacy page: what is stored, processors, retention & keeping it true
│   ├── terms-of-service.md                # Public /terms page, DMCA takedowns & why Map Studio takes no uploads
│   ├── notifications-and-sound.md         # Tab title, match sounds, turn emails & notification bell
│   ├── display-settings.md                # Every Display Settings option & how choices are saved
│   ├── map-looks.md                       # Per-player choice among a map's looks (skins)
│   ├── map-options.md                     # Map options panel: smooth zoom
│   ├── territory-names.md                 # Full or abbreviated territory names on map, orders & press
│   └── themes.md                          # Default, Aero & 1901 themes: packages, components & surfaces
├── backend/
│   ├── README.md                          # Backend overview, FastAPI setup & test harness
│   ├── api-reference.md                   # Complete REST & WebSocket API reference
│   ├── adjudicator.md                     # Adjudication engine, DATC algorithm & resolution mechanics
│   ├── validator.md                       # Pre-flight validator & tactical sanity check rules
│   └── map-data.md                        # Province topologies, adjacencies & split coasts
├── frontend/
│   ├── README.md                          # Frontend overview, view architecture & tooling
│   ├── state-management.md                # Server-authoritative sync, hypothetical isolation & WebSocket client
│   ├── map-renderer.md                    # Interactive GameMap SVG, layers, pan/zoom & click-to-order
│   ├── sidebar-and-controls.md            # Dual collapsible sidebars, order controls & SanityCheckModal
│   └── styling-and-themes.md              # Cartographic design system, CSS layers, power palettes & responsive rules
└── guides/
    ├── development.md                     # Setup, local workflows, testing, E2E runner & troubleshooting
    ├── custom-maps.md                     # 4-layer Map Pack schema, validation, env vars & Supabase seeding
    ├── google-cloud-deployment.md         # GCP Cloud Run + Supabase serverless deployment & Terraform IaC
    ├── observability-and-dashboards.md    # Cloud Monitoring dashboards, telemetry schemas & triage playbook
    ├── trademark-hygiene.md               # Where "Diplomacy" may appear, non-affiliation notice & name clearance
    └── rulebook-reference.md              # Standard 1901 Diplomacy rules mapped to engine behavior
```

### Where to start

```mermaid
flowchart TD
    Start{"What are you doing?"} -->|"Running or testing locally"| Dev["guides/development.md"]
    Start -->|"Changing a game rule"| Rules["guides/rulebook-reference.md<br/>backend/adjudicator.md · backend/validator.md"]
    Start -->|"Adding or changing an endpoint"| API["backend/api-reference.md<br/>architecture/secrecy-and-authorization.md"]
    Start -->|"Touching saves or the database"| DB["architecture/consistency-and-persistence.md<br/>architecture/database.md"]
    Start -->|"Changing the UI"| FE["frontend/README.md → sidebar-and-controls.md<br/>map-renderer.md · styling-and-themes.md"]
    Start -->|"Changing client state or sync"| SM["frontend/state-management.md<br/>architecture/service-interactions.md"]
    Start -->|"A user-facing feature"| Feat["features/README.md"]
    Start -->|"A new map"| Maps["guides/custom-maps.md<br/>architecture/map-agnostic-engine.md"]
    Start -->|"Deploying or reading production"| Ops["guides/google-cloud-deployment.md<br/>guides/observability-and-dashboards.md"]
    API --> DM["architecture/data-models.md"]
    SM --> DM
```

---

## 1. System Architecture & Cross-Cutting Design

- [System Overview & Architecture](architecture/system-overview.md): High-level topology, architectural principles, state synchronization, and sandbox checkpointing.
- [Runtime & Infrastructure Model](architecture/runtime-and-infrastructure.md): Cloud Run scale-to-zero (`min_instance_count = 0`, `max_instance_count = 1`), lazy loading, request-driven phase clock, and WebSocket heartbeats/timeouts.
- [Map Studio: Cropping a Map from the World](architecture/map-studio-world-crop.md): The one way to make a map in Studio: picking a region, the locked coastline, how borders and links are drawn, what a saved map keeps of its crop, and refreshing the Natural Earth data.
- [Runtime Feature Flags](architecture/feature-flags.md): Fail-closed runtime flags (`ENABLE_MAP_STUDIO`, `ENABLE_AERO_THEME`, `GET /api/features`), pre-validation `404` route guards, lazy chunk splitting, and Cloud Run/Terraform/CI toggling.
- [Consistency & Persistence](architecture/consistency-and-persistence.md): In-memory L1 store vs. Supabase JSONB, coalesced write-through saves, `state_revision` optimistic concurrency, and atomic board edits.
- [Secrecy & Authorization](architecture/secrecy-and-authorization.md): Order masking (`sanitize_game_state_for_viewer`), WebSocket `auth` handshake, press visibility, and per-seat mutation checks.
- [Identity & Authentication](architecture/identity-and-auth.md): Supabase JWT verification, guest vs. signed-in vs. local demo sign-in, profiles, creator identity, and private-match passcodes.
- [Database Setup & Row-Level Security](architecture/database.md): Mermaid ER diagram, JSONB storage design (`multiplayer_games`, `map_packs`), and RLS security boundaries.
- [Service Interactions & Frontend Communication](architecture/service-interactions.md): Frontend-to-backend/Supabase topology and sequence diagrams for Auth, WebSockets, Lobby, Sandbox, and `/game/<id>` routing.
- [Data Models & Contracts](architecture/data-models.md): Authoritative schemas for `GameState`, `Order`, `Unit`, `ValidationIssue`, `PressMessage`, `MapManifest`, and `CampaignStatsResponse`.
- [Map- & Nation-Agnostic Engine Architecture](architecture/map-agnostic-engine.md): Architecture for custom maps and nations (`PowerId`, `BoardTopology`, a rules engine that takes any map, `SupabaseMapStore`, `GameMap`, and Phase 3 Creator Studio).

## 2. Features & User Workflows

- [Features Index](features/README.md): A map of the whole site and of a match, every feature page grouped by area, and how to write a new one.
- [New Game Page, Waiting Room & Game Options](features/new-game.md): Hosting a match at `/new` (essentials first, variants after, the starting board and At a glance beside them), the waiting room where players gather until the host presses Start (and the host can remove a player), game options (`GameRules`) and how to add one, press rules, and remembered settings.
- [Lobby Browse, Filtering & My Games](features/lobby-browse-and-filtering.md): Public match browser, server-side filters/paging, My Games urgency sorting, and MiniMap previews.
- [Giving & Finalizing Orders](features/orders-and-finalizing.md): Ordering on the map and in the order panel, defaults for unordered units, errors and warnings, the sanity check, Finalize and Unlock, and when a turn resolves by itself.
- [Turn Clock (Phase Timer)](features/turn-clock.md): Movement duration voting, fixed Retreats/Adjustments clocks, extensions, pause/ready-up, and request-driven expiry.
- [Press & Diplomacy](features/press-and-diplomacy.md): Public and private threads, signed vs. anonymous messages, move suggestions, unread tracking, and independent storage.
- [Sandbox & Hypothetical Mode](features/sandbox-and-hypothetical-mode.md): Opening and saving sandboxes (New Sandbox, Save Sandbox), ephemeral `sbx_*` multiplayer branches, checkpoints, and board-state export.
- [Admin & Creator Controls](features/admin-and-creator-controls.md): Turn rollback, set-turn, atomic `board-edit` batches, audit log, and player acknowledgments.
- [Display Settings](features/display-settings.md): Every option in the Display Settings dialog (spacing, zoom controls, standings order, theme, piece style, marks, unit size, names, sounds) and how choices are saved on the device and the account.
- [Map Looks](features/map-looks.md): A map's looks (art and colors over the same provinces): the player picks one, separately from the theme; painted land, each season's snow and close-ups; looks are declared as `skins` in the pack manifest.
- [Spring 1901 Openings](features/openings.md): Book openings for the power being ordered on the first turn, with strengths, weaknesses and zine sources, a map preview, and one-click use as the player's orders.
- [Spectating](features/spectating.md): Read-only observation of public or passcode-unlocked matches, spectator bar, public press, and claiming an open seat.
- [Surrender, Leaving & Civil Disorder](features/surrender-and-civil-disorder.md): Surrendering (staying to watch or leaving), leaving before, during and after a match, what Civil Disorder does to a power's units, and who can bring it back.
- [Game Over & Turn History](features/game-over-and-history.md): 18-SC victory, surrender, full-campaign `GAME_HISTORY` inspection, past-turn arrows, and ownership-change log.
- [Campaign Statistics & War Ledger](features/campaign-stats-and-awards.md): On-demand War Ledger metrics, Supply Center timeline, diplomatic support matrix, and campaign awards.
- [Global Statistics Page](features/game-stats.md): The public `/stats` page across every finished multiplayer match (country results, common moves, hot spots, alliances and rivalries, openings after 300 games), its 3-game privacy floor and its cache.
- [Sign-In & Account Settings](features/sign-in-and-account-settings.md): Password, magic link, Google, Discord and passkey sign-in, username rules and changes, profile portraits, and the Account Settings page.
- [Account Deletion](features/account-deletion.md): Deleting your own account from Account Settings, what happens to live and finished seats, hosted games, sandboxes, admin logs and statistics, and the order the server does it in.
- [Privacy Policy Page](features/privacy-policy.md): The public `/privacy` page, where it is linked (sign-in modal, account menu), what data it describes and the rule that it changes with what the app stores.
- [Terms of Service & Copyright Takedowns](features/terms-of-service.md): The public `/terms` page (acceptable use, age, content license, removal, disclaimers), the DMCA notice-and-takedown process, and why Map Studio takes no uploads.
- [Global Search & User Profiles](features/search-and-profiles.md): Unified `Cmd+K` search across Games and Users, privacy guarantees, career stats, and `/profile` / `/users/:username` pages.
- [Notifications & Sound Effects](features/notifications-and-sound.md): Tab title attention indicators, distinct chimes for press, turns, clock votes and host actions, turn emails, and the notification bell.
- [Map Options](features/map-options.md): The panel under Fit Map and the Display Settings Map group, starting with Smooth zoom, which eases the zoom buttons between levels.
- [Territory Names](features/territory-names.md): Per-player choice of full names or upper-case three-letter abbreviations across the map, order panel and press links.
- [Interface Themes](features/themes.md): Default, Frutiger Aero and 1901 themes for the app around the map, built from theme packages, shared components and surfaces (dialogs as letters, press as telegrams).

## 3. Backend Engine (FastAPI & Python)

- [Backend Overview](backend/README.md): FastAPI service architecture, package boundaries, and pytest harness.
- [REST & WebSocket API Reference](backend/api-reference.md): Complete endpoint specifications, request/response contracts, and WebSocket protocol.
- [Adjudication Engine (`adjudicator/`)](backend/adjudicator.md): How a phase is resolved with godip through the `godip-bridge` program: movement, retreats, adjustments, previews, legal orders and rulings.
- [Order Validator & Sanity Checks (`validator/`)](backend/validator.md): Diagnostics engine detecting illegal moves, self-bounces, friendly fire, and broken convoys.
- [Map Data & Topology (`topology/`)](backend/map-data.md): `BoardTopology`, how the rules engine gets a map and what it checks, dual-coast mechanics (`STP`, `SPA`, `BUL`), and `europe_1901` stats.

## 4. Frontend Application (React 19, TypeScript, Vite)

- [Frontend Architecture](frontend/README.md): React 19 structure, feature directories, Vite proxy, and Vitest setup.
- [State Management & API Sync](frontend/state-management.md): Server-authoritative state synchronization, hypothetical isolation, `/game/<id>` routing, and WebSocket client.
- [Map Renderer (`GameMap`)](frontend/map-renderer.md): Map Pack SVG renderer, pan/zoom engine, interactive order arrows, native border/sea fallbacks, and piece styles.
- [Dual Collapsible Sidebars & Tactical Controls](frontend/sidebar-and-controls.md): Layout principles, top bar display settings, order entry, press/standings panels, and `SanityCheckModal`.
- [Styling & Cartographic Theme](frontend/styling-and-themes.md): CSS cascade layers, CSS Modules, antique brass/parchment design system, power palettes, and compact phone layout.

## 5. Guides & References

- [Local Development & Testing Guide](guides/development.md): Quickstart commands, `pytest`, Vitest, E2E runner, playtest harness, and troubleshooting.
- [Authoring, Validating & Seeding Custom Map Packs](guides/custom-maps.md): 4-layer Map Pack schemas (`maps/<map_id>/`), `seed_maps.py --dry-run` validation, environment variables, and Supabase sync.
- [Google Cloud Serverless Deployment Blueprint](guides/google-cloud-deployment.md): Cloud Run scale-to-zero hosting, Terraform IaC, and GitHub Actions CI/CD.
- [Observability, Dashboards & Telemetry Maintenance Guide](guides/observability-and-dashboards.md): Live Cloud Monitoring dashboards, structured JSON telemetry schemas, baselines, and CLI triage recipes.
- [Trademark Hygiene](guides/trademark-hygiene.md): Where the word "Diplomacy" may and may not appear, the non-affiliation notice, the audit, and the clearance check for the name "Traitorous".
- [Diplomacy 1901 Rulebook Reference](guides/rulebook-reference.md): Exact correspondence between classic 1901 rules and engine behavior.

---

## Technology Stack Summary

| Layer | Technologies | Purpose |
| :--- | :--- | :--- |
| **Backend API** | Python 3.13+, FastAPI, Pydantic v2, Uvicorn | Authoritative state, order validation, and turn lifecycle |
| **Rules Engine** | Go, `zond/godip` (`godip-bridge/`) | DATC adjudication on any map, run by the backend as a child process |
| **Frontend UI** | React 19, TypeScript, Vite, Lucide React | Cartographic SVG map, reactive sidebars, press, and sanity checks |
| **Auth & Database** | Supabase Auth, PostgreSQL (JSONB + RLS) | Multi-user JWT auth, profiles, durable game state, history, and press |
| **Deployment & Ops** | Docker, Google Cloud Run (`max-instances=1`), Terraform, Cloud Monitoring | Scale-to-zero single-container hosting and log-based observability |
| **Testing** | Pytest, `go test`, Vitest + Testing Library, Playwright E2E runner | Unit/integration API tests, UI/CSS layer tests, and E2E verification |
