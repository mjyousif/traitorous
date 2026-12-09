---
name: codebase-modularity
description: Use when adding, refactoring, or reviewing code in this codebase. Guides modular architecture, file size ceilings, single-responsibility extraction, and monolith prevention across backend routers and frontend components.
---

# Codebase Modularity & Monolith Prevention Guide

This repository enforces strict modularity and separation of concerns to prevent files from growing into unmaintainable monoliths.

## 1. File Size Guardrails & Decomposition Thresholds

- **Target Size**: 150 – 350 lines per file for most business logic, components, routers, and test suites.
- **Ceiling / Hard Threshold**: **500 lines**.
  - Any new file exceeding 500 lines is a code smell and must be decomposed before merging.
  - Large declarative data tables are explicit exceptions, provided they contain pure static declarations with zero tangled logic. Map data (SVG coordinates, adjacency, placements) belongs in the JSON map packs under `maps/`, not in code.
- **The Ratchet Rule for Existing Large Files**:
  - Existing files that exceed the ceiling (e.g., `GameMap.tsx`, `App.tsx`, `MacroSidebar.tsx`) must NOT receive new monolithic blocks of logic.
  - When modifying an existing large file, follow the ratchet principle: extract touched features, handlers, subcomponents, or hooks into separate files under the appropriate sub-package or feature folder. Every PR touching a large file should leave it smaller or at least no more bloated.

## 2. Backend Modularity (`backend/`)

- **`backend/main.py` is an Assembler, Not a Dumping Ground**:
  - `main.py` must only configure CORS, security headers, middleware, lifetime events, and include routers via `app.include_router()`.
  - **Never add route handlers (`@app.get`, `@app.post`) directly to `main.py`**.
  - Don't re-export names from `main.py` for tests. Tests import a name from the module that owns it and patch it there: `storage.supabase.<fn>` for the Supabase calls (production calls them through the `supabase` module, so one patch covers every caller, the game socket included), `storage.store.<fn>` for store/persistence helpers (`GAMES`, `persist_game`), `services.turn_service.<fn>` for turn-lifecycle helpers (`execute_adjudication`, `tick_timer`).
- **Domain-Driven Modular Routers (`backend/api/`)**:
  - Every HTTP endpoint and WebSocket connection belongs in a domain-partitioned router under `backend/api/` (see `docs/backend/README.md` for the current directory overview).
  - When adding a new feature area or resource, create a new router in `backend/api/<resource>.py` and include it in `main.py`'s guarded router loop, so `saved_sandbox_guard` covers it. `test_every_api_route_is_behind_the_saved_sandbox_guard` fails otherwise.
- **Pure Core Engine (`backend/engine/`)**:
  - Keep adjudication, graph topology, AI calculation and blunder validation in `engine/`, independent of HTTP/FastAPI, the store and sockets. Code that reads `storage`, broadcasts over `ws` or raises `HTTPException` (turn lifecycle, readiness, request guards) goes in `services/`. `tests/unit/test_layering.py` fails on an import pointing the wrong way, including one hidden inside a function.
- **Data & Models (`backend/domain/`)**:
  - Keep Pydantic models cleanly structured. Split out request/response DTOs if domain models become too dense.
- **State & Persistence (`backend/storage/`)**:
  - Maintain the clean separation between in-memory store (`store.py`) and external persistence (`supabase.py`).
- **Security & Authorization (`backend/security/`)**:
  - Keep token validation (`auth.py`) and viewer state masking (`secrecy.py`) isolated and reusable.
- **Backend Shared-Helpers Catalog**:
  - `services/turn_service.py`: `publish_game_state`, `execute_adjudication`, `tick_timer`, `refresh_timer`, `timer_players`
  - `engine/order_utils.py`: `turn_label`, `refresh_diagnostics_and_simulation`, `create_default_orders`
  - `services/order_guards.py`: `reject_stale_turn`, `reject_if_game_over`, `reject_if_surrendered`, `validate_order_references`, `validate_build_slot`
  - `services/readiness.py`: `everyone_is_ready`
  - `storage/store.py`: `resolve_game`, `resolve_game_with_summary`, `delete_game_everywhere`, `is_private_sandbox`, `persist_game`, `sync_summary`, `evict_game`
  - `security/secrecy.py`: `sanitize_game_state_for_viewer`, `sanitize_summary_for_viewer`, `require_seat_holder`, `require_own_seat`, `verify_power_authorization`, `verify_admin_access`, `require_view_access`
  - `ws/connection_manager.py`: `build_game_update_payload`, `build_lobby_update_payload`, `broadcast_game_update`, `broadcast_lobby_update`

## 3. Frontend Modularity (`frontend/src/`)

- **Feature-Based Subcomponent Folders**:
  - High-complexity components must decompose their visual sub-layers, modals, or tab views into dedicated subdirectories under `components/<feature>/`:
    - `components/map/`: SVG sub-layers (`ProvincePolygon.tsx`, `SupplyCentersLayer.tsx`, `MapNamesLayer.tsx`, `StaticLayers.tsx`, `curveGeometry.ts`).
    - `components/macro/`: Unit order cards (`UnitMacroCard.tsx`), build quota cards (`BuildSlotCard.tsx`).
    - `components/lobby/`: The public game browser (`GameBrowser.tsx` with its rows, filters and pager), the Join with code form (`JoinWithCodeCard.tsx`), the private-campaign dialog.
    - `components/newGame/`: The `/new` page, one file per card in `sections/`, the preview column (`NewGamePreview.tsx`) and the draft hook (`hooks/useNewGameDraft.ts`). Each game option is its own file in `gameOptions/options/`, registered in `gameOptions/registry.ts`.
    - `components/admin/`: Admin settings menu and modal controls (`AdminSettingsMenu.tsx`, `TurnControlTab.tsx`, `AdminActionWarningModal.tsx`).
- **Hook Extraction for Stateful Logic (`frontend/src/hooks/`)**:
  - Extract complex state management, WebSockets, media queries, or device preferences into custom hooks (e.g., `useDiplomacyWebSocket.ts`, `useCompactLayout.ts`, `useDisplayPrefs.ts`) instead of jamming hundreds of lines of `useEffect` into `App.tsx`.
- **Pure Functional Utilities (`frontend/src/utils/`)**:
  - Mathematics, pathing, reachability, permissions, and formatting logic belong in pure utility modules with dedicated Vitest tests (`orderHelpers.ts`, `mapCameraHelpers.ts`, `adminHelpers.ts`, `timerHelpers.ts`).

## 4. Test Suite Partitioning

- Avoid single 1,000+ line test suites.
- Unit tests mirror the package they cover (`tests/unit/engine/validator/test_legality.py` for `engine/validator/legality.py`); integration tests go under `tests/integration/`, grouped by router or feature (`tests/integration/api/turn_clock/`).
- Shared fixtures go in the folder's `conftest.py`, plain helpers in a `helpers.py` beside the tests. Don't copy a helper into two test files.
- Each test file must pass on its own. Seed what it needs (lobbies, a fresh board) in a fixture instead of relying on tests that run earlier.
- For frontend, keep tests close to their code: `Component.test.tsx` or `helper.test.ts`.

## 5. Review Checklist for Agents

Before concluding any refactor or feature:
1. Run `git diff --stat origin/main` to inspect changed files.
2. Check if any modified file exceeded 500 lines or grew substantially without modular extraction.
3. Ensure no new API endpoints were added directly to `backend/main.py`.
4. Ensure new UI elements are extracted to subcomponents rather than inlined as hundreds of JSX lines in `App.tsx` or `GameMap.tsx`.
