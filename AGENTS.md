# AGENTS.md — Traitorous Operational Guide

> **Entry points**: This file is the root guide for all coding agents (Antigravity, Claude Code, Codex). Project skills live only in `.agents/skills/<name>/SKILL.md` (linked to git-ignored `.claude/skills/` by `scripts/link_skills.py` via the `.claude/settings.json` `SessionStart` hook). Never create `CLAUDE.md` or copy skills elsewhere. Keep this file **lean** (`test_agent_docs.py` enforces ≤ 12 KB, ≤ 180 lines, ≤ 600 B/line): put subsystem invariants in `docs/` and task checklists in `.agents/skills/`.

---

## 1. Quick Reference Commands

- **Run locally — Tier 1 (default, no Docker, demo sign-in)**:
  - Windows: `.\scripts\dev.ps1` (add `-SeparateWindows` for separate terminals)
  - Cross-platform: `python scripts/quickstart.py` (or `./scripts/dev.sh`)
- **Run locally — Tier 2 (Docker + Supabase CLI: Postgres, Auth, Storage, Studio `54323`, Mailpit `54324`)**:
  - `.\scripts\dev.ps1 -Full` (`-ResetDb`, `-StopFull`) · `./scripts/dev.sh --full` · `python scripts/quickstart.py --full`
- **Backend** (Python 3.13+, `uv` venv at `.venv/`):
  - `uv sync` (add `--no-dev` for runtime only) · `uv add <pkg>` (commit `pyproject.toml` + `uv.lock`)
  - `python scripts/build_bridge.py` (needs Go; builds the rules engine, `godip-bridge/`; the dev and test scripts run it)
  - `python -m pytest backend/ -v` (every test file must also pass standalone) · `go test ./...` (from `godip-bridge/`)
  - `ruff check backend/` · `ruff format --check backend/`
  - Manual server: `uvicorn main:app --reload --host 127.0.0.1 --port 8000` (from `backend/`; set `ALLOW_INSECURE_DEV_AUTH=true` for demo sign-in)
- **Frontend** (React 19, TypeScript, Vite, Biome, Vitest — run from `frontend/`):
  - `npm ci` · `npm run dev` (`http://localhost:5173`, proxies `/api` & `/ws` → `:8000`)
  - `npm run lint` · `npm run format:check` · `npm run typecheck` (`npx tsc --noEmit`) · `npm test` · `npm run build`
- **Fullstack lint & format**: `.\scripts\lint.ps1` (`./scripts/lint.sh`) · `.\scripts\format.ps1 -Check` (`./scripts/format.sh --check`)
- **Interactive E2E verification** (`scripts/e2e_runner.py`, captures desktop + phone screenshots in `artifacts/e2e/`):
  - `python scripts/e2e_runner.py list`
  - `python scripts/e2e_runner.py run <scenario>` (`--headed`; use `--all` only for broad layout/state changes)
- **Deploy, Terraform & GCP telemetry**: See [google-cloud-deployment.md](docs/guides/google-cloud-deployment.md) and [observability-and-dashboards.md](docs/guides/observability-and-dashboards.md).

---

## 2. Architecture & Package Boundaries

FastAPI + Pydantic v2 backend with its rules engine in Go (`zond/godip`, run as a child process), React 19 + TypeScript + Vite SVG frontend, Supabase Auth + PostgreSQL (RLS), deployed as a single scale-to-zero Cloud Run container (`max-instances=1`). Full topology in [docs/architecture/system-overview.md](docs/architecture/system-overview.md).

- **Backend (`backend/`)** — full package map in [docs/backend/README.md](docs/backend/README.md):
  - `main.py` is a pure assembler (< 350 lines): no `@app.get`/`@app.post` handlers, no test re-exports (tests patch the owning module, e.g. `storage.supabase.<fn>`).
  - Strict import layering enforced by `backend/tests/unit/test_layering.py` (including imports inside functions): `domain` ← `engine` ← `storage` / `security` / `ws` / `scenarios` ← `services` ← `api`.
  - `engine/` is pure rules: imports only `domain` and the read-only `storage.map_store` port (no FastAPI, store, sockets, or `HTTPException`).
  - `runtime_mode.py` is the single gate for local-dev vs. hosted behavior (hosted always wins); `features.py` holds fail-closed runtime flags.
- **Frontend (`frontend/src/`)** — full package map in [docs/frontend/README.md](docs/frontend/README.md):
  - `App.tsx` coordinates state hooks (`hooks/`) and view switching into `components/<feature>/`; `types/` strictly mirrors `backend/domain/`; `utils/` holds pure helpers; `map/` loads 4-layer map packs from `maps/<map_id>/`; `gameOptions/` registers `GameRules` options.
  - Styling uses CSS Modules (`*.module.css`) with cascade layers `base, components, compact` declared once in `styles/index.css` (imported first by `main.tsx`). Enforced by `styles/cssGuard.test.ts` (no unlayered CSS, no width `@media`, no `backdrop-filter`, no `:global(.module-class)`).

---

## 3. Universal Non-Negotiable Invariants

These apply everywhere; subsystem invariants live in `docs/` and `.agents/skills/`:

1. **No default game**: Every game route requires `game_id` (`422` if omitted); `activeGameId` is `''` until a game opens.
2. **Viewer secrecy (fog of war)**: Every live `GameState` response, broadcast, or sandbox export goes through `sanitize_game_state_for_viewer`, and every summary through `sanitize_summary_for_viewer` (regardless of `status`). Passcodes and tokens never travel in URLs.
3. **Token-only identity & zero PII in game blobs**: Caller identity comes only from the verified JWT (`get_current_user`), creator checks only via `security.creator.is_creator`, and display names resolve by UUID via `storage.profiles` (`public.profiles`). Never store emails or denormalized names in persisted game JSONB.
4. **Single-instance memory authority**: Cloud Run runs `--max-instances 1`. Loaded memory wins over Supabase; `SupabaseUnavailable` is never "not found"; call `persist_game` after every mutation. No background threads (request-driven `tick_timer`); middleware stays pure ASGI.
5. **Backward-compatible `GameRules`**: New fields default to pre-existing behavior so stored rows load without migration. Server enforces every rule; client mirrors it.
6. **Desktop-first with mobile parity**: Keep desktop (`1440×900`) and phone (`390×844`, `[data-layout='compact']`) in sync via shared components in the same PR. No GPU-heavy CSS gradients or blur under or over the map.
7. **Self-hosted fonts, legal accuracy & trademark hygiene**: Web fonts ship via Fontsource (`styles/fonts.css`, CSP `font-src 'self'`). Never brand anything "Diplomacy" (Hasbro trademark — see [trademark-hygiene.md](docs/guides/trademark-hygiene.md)). Changes to stored data, logs, or uploads update Privacy Policy / Terms in the same PR.
8. **Type-contract parity & modularity**: Update `backend/domain/` and `frontend/src/types/` together. Target 150–350 lines/file; 500-line hard ceiling with ratchet rule on legacy files (`modularityGuard.test.ts`).

---

## 4. Project Skills

Read the matching `.agents/skills/<name>/SKILL.md` before starting that kind of work (kept in sync with `.agents/skills/` by `backend/tests/unit/test_agent_docs.py`):

| Skill | Use when |
| :--- | :--- |
| `change-readiness` | Starting a GitHub issue, bug fix, new feature, enhancement, refactor, or ambiguous request before coding |
| `verify-change` | Finishing any change: picks pytest / tsc / vitest / build / E2E checks and walks the docs & legal checklist |
| `codebase-modularity` | Adding, refactoring, or reviewing code to enforce file size ceilings and prevent monoliths |
| `secrecy-review` | Adding or changing an endpoint, WebSocket message, broadcast, save path, sandbox, press, or admin action |
| `security-audit` | Touching sign-in, accounts, limits, endpoints, sockets, migrations/RLS, uploads, rendered SVG/HTML, dependencies, CI, or deploy; or auditing the app |
| `frontend-change` | Editing the map, sidebars, top bar, modals, CSS, display settings, piece styles, or phone layout |
| `open-pr` | Committing, opening or updating a PR, attaching screenshots, or resolving stacked-PR conflicts |
| `db-persistence` | Modifying Supabase persistence, migrations, profile resolution, or lobby/game serialization |
| `supabase`, `supabase-postgres-best-practices` | Anything touching Postgres schema, RLS, migrations, queries, or Supabase Auth |
| `create-map` | Building or changing a 4-layer Map Pack under `maps/` with `scripts/map_cli.py` |

---

## 5. Documentation Map

Full index in [docs/README.md](docs/README.md). Every doc under `docs/` has a `## Contents` TOC and documents systems & invariants, never file-by-file inventories.

| Area you are touching | Read first |
| :--- | :--- |
| Secrecy, auth, persistence, runtime, feature flags, maps | [docs/architecture/secrecy-and-authorization.md](docs/architecture/secrecy-and-authorization.md), [identity-and-auth.md](docs/architecture/identity-and-auth.md), [consistency-and-persistence.md](docs/architecture/consistency-and-persistence.md), [runtime-and-infrastructure.md](docs/architecture/runtime-and-infrastructure.md), [database.md](docs/architecture/database.md), [data-models.md](docs/architecture/data-models.md), [map-agnostic-engine.md](docs/architecture/map-agnostic-engine.md) |
| Any player-facing feature (lobby, orders, clock, press, sandbox, waiting room, draws, stats, profiles, themes, account deletion) | [docs/features/README.md](docs/features/README.md) → the matching feature page |
| Backend routers, adjudicator, validator, map topology | [docs/backend/README.md](docs/backend/README.md), [api-reference.md](docs/backend/api-reference.md), [adjudicator.md](docs/backend/adjudicator.md), [validator.md](docs/backend/validator.md), [map-data.md](docs/backend/map-data.md) |
| Frontend map renderer, sidebars, state sync, CSS/themes | [docs/frontend/README.md](docs/frontend/README.md), [map-renderer.md](docs/frontend/map-renderer.md), [sidebar-and-controls.md](docs/frontend/sidebar-and-controls.md), [state-management.md](docs/frontend/state-management.md), [styling-and-themes.md](docs/frontend/styling-and-themes.md) |
| Local setup, custom maps, GCP deploy, telemetry, rulebook | [docs/guides/development.md](docs/guides/development.md), [custom-maps.md](docs/guides/custom-maps.md), [google-cloud-deployment.md](docs/guides/google-cloud-deployment.md), [observability-and-dashboards.md](docs/guides/observability-and-dashboards.md), [rulebook-reference.md](docs/guides/rulebook-reference.md) |

---

## 6. Working Rules & PR Governance

- **Fetch first**: `main` moves fast (`git fetch origin`, base on `origin/main`). Direct pushes to `main` are blocked; PRs require 1 approval, green CI (`Backend Tests (Pytest)`, `Frontend Tests & Build Check`, `Dependency Licences`), and squash merge.
- **Reproduce & test the adversary**: Write a failing test before fixing a bug. For multiplayer changes, test with two players attempting to read or mutate each other's state.
- **Keep checks and docs current**: Every UI/behavioral PR requires desktop + phone after-screenshots from `artifacts/e2e/` (`verify-change`, `open-pr`). Never hardcode counts in prose. Delete obsolete absence assertions when removing an element (keep leak guards).
- **Where to record new invariants**: Put subsystem invariants in the matching `docs/architecture/*.md` or `docs/features/*.md` page (and recurring agent pitfalls in `.agents/skills/<name>/SKILL.md`). Only add to `AGENTS.md` §3 if it applies to *every* task across the repo.
- **PowerShell `gh` rule (NEVER inline `--body`)**: PowerShell corrupts backticks and `$vars`. Always write PR/issue bodies to a scratch file (e.g. `.pr_body.md`), pass `--body-file`, and delete the file immediately.
- **Never commit generated output**: `artifacts/`, `.pr_body.md`, `.venv/`, `node_modules/`, `dist/`.
