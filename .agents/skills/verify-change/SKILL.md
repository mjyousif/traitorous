---
name: verify-change
description: Use before declaring any code change done or opening a PR. Runs the right backend, frontend and E2E checks for the files touched, then walks the documentation and type-contract checklist. Triggers - finishing a feature or fix, "is this ready", pre-PR checks, CI failures.
---

# Verify a change

Run from the repo root. Work out what you touched first (`git diff --stat origin/main`), then run only what applies, but never skip the docs step.

In a fresh worktree run `npm ci` in `frontend/`, `uv sync` and `python scripts/build_bridge.py` (needs Go) first, or the dev servers won't start and most backend tests fail.

## 1. Pick the checks

| You touched | Run |
| :--- | :--- |
| `backend/**` | `python -m pytest backend/ -v` (every `backend/tests/**/test_*.py` must pass, not just the file you edited), plus the matching E2E scenario if UI-visible behavior changed |
| `godip-bridge/**` | From that folder `gofmt -l .` (prints nothing), `go vet ./...` and `go test ./...`. Then rebuild it (`python scripts/build_bridge.py`), run the backend checks, and restart a running dev server |
| `backend/domain/*.py` or `frontend/src/types/diplomacy.ts` | Change **both** files together, then the backend and frontend checks |
| `frontend/src/**` | `cd frontend; npm run lint; npx tsc --noEmit; npm test; npm run build` (run `npm run format` first after scripted/bulk edits, since Windows defaults to `CRLF`) |
| `GameMap.tsx`, sidebars, modals, any `*.module.css`, `MapPiece.tsx`, phase-flow UI | The relevant E2E scenario (below) |
| `supabase/migrations/**` | Read the `supabase`, `supabase-postgres-best-practices` and `db-persistence` skills, then see "Migrations" |
| Sign-in, accounts, limits, endpoints or request models, sockets, migrations, uploads, rendered SVG/HTML, dependencies, `Dockerfile`, `terraform/`, `.github/` | The `security-audit` skill in change-review mode, before opening the PR |
| `backend/telemetry.py`, `scripts/sync_gcp_monitoring.py`, `terraform/monitoring.tf`, `terraform/dashboards.tf` | Run `python -m pytest backend/tests/unit/test_telemetry.py -v` and `python scripts/sync_gcp_monitoring.py --project test --dry-run`, and keep `docs/guides/observability-and-dashboards.md` updated |
| What an email says (`backend/services/notifications/turn_email.py`, its subject, body or footer) | The backend checks, then `python scripts/render_turn_emails.py --ref origin/main` and `python scripts/render_turn_emails.py` (needs `npm ci` in `frontend/`). Open the before and after renders at both sizes in `artifacts/e2e/turn_email/`. An email is user-facing, so its screenshots go on the PR like any UI change |
| `scripts/`, `Dockerfile`, `terraform/`, `.github/` | Re-read the matching section of `docs/guides/google-cloud-deployment.md` and run the script's dry or help mode if it has one |

`scripts/test.ps1` / `scripts/test.sh` run pytest, vitest, and the build in one go (`-E2E` / `--e2e` adds the browser scenarios).

## 2. E2E scenarios (`scripts/e2e_runner.py`)

`python scripts/e2e_runner.py list` shows them. Map the change to one:

- orders, arrows, map clicks → `movement`
- sandbox or War Room → `sandbox`
- Sanity Check modal, validator → `blunder`
- retreats or dislodgement → `retreats`
- winter builds or disbands → `builds`
- units lost in a turn, disbands or builds left unchosen → `losses`
- the sidebar shells, their collapse and expand transition, tablet auto-collapse (`SidebarBody`, `SidebarChrome.module.css`) → `sidebars`
- the phone game screen (order sheet, docked bar, tools drawer) → `mobile`; any other phone or `compact` change → the feature's own scenario, which has a phone test
- Display Settings' sections, map options, smooth zoom, unit size → `display_settings`
- the Privacy Policy or Terms pages and their links → `legal`
- turn selector, past turns on the map, `/api/history` → `history`
- convoy reachability, fleet chains, green/blue convoy highlights → `convoy_scenarios`
- Game Over modal, victory conclusion, winner pill → `game_over`
- the end year (`GameRules.end_year`, `engine/end_year.py`) and quiet phases (press rule `quiet`) → `end_year`
- keyboard focus: `Modal`, `useDismissableLayer`, `IconSelectDropdown`, `useFocusHandoff`, the phone overlays → `keyboard`
- press (chat), its section in the tools sidebar, `/api/press` → `press`
- Spring 1901 openings (a map pack's `openings.json`, `macro/OpeningsList.tsx`, the opening preview in `suggestionStore`) → `openings`
- homepage for a player with games: map hero, mini map, other-games strip, `board` on `/api/games/mine`, the placeholders a fresh load shows before auth and the player's games are in → `lobby_home`
- the lobby's public game browser, its filters, rows and seat claims, `/api/games/browse` → `lobby_browser`
- Account Settings' Delete Account card, `DELETE /api/account`, account deletion's effect on a rival's live match → `account_deletion` (desktop and phone)
- Account Settings' Turn Emails card (turn emails, `/api/notifications/settings`), Sign-in card (change password & email) and Sign-In modal's Forgot password? flow → `account_credentials` (desktop and phone)
- unified top-bar dropdown, profile header, Administrator, Change Game, Sign Out → `top_bar_menu`
- global search (`Ctrl+K` / navbar), user profiles (`/profile`, `/users/:username`), `/api/search`, `/api/users/*/profile` → `search_and_profiles`
- the public Statistics page (`/stats`, `components/globalStats/`, `GET /api/stats/global`, the account menu's Statistics item) → `stats` (it wins three matches, then checks desktop and phone)
- admin Direct-Edit board changes, concurrent orders during board-edit, Resolve Turn, `AdminActionWarningModal` → `admin_resolve_turn` (aliases: `admin`, `admin_board_edit`)
- Map Creator Studio (`components/studio/`, `utils/studio/`, `/api/studio/maps/*`), hosting on a custom map → `map_studio`
- interface themes (`styles/theme-*.css`, `ThemeSettingsSection`), theme pieces (`utils/themePieces.ts`, `pieces/styles/BlockPiece`, `BubblePiece`), map looks (`manifest.skins`, `map/mapSkins.ts`, `setMapTheme`), the lobby's featured game and mini map under a theme → `themes` (alias: `map_looks`)
- the players' side of the turn clock: the phase vote, asking for more time, a long-term game's pause requests and the top bar's Ready Up (`PhaseTimerWidget`, `TopBarTurnClock`, `/api/games/{id}/timer/*`, `engine/phase_timer.py`) → `clock_votes` (the host's overrides are `admin_turn_clock`)
- the host's Kick / Ban / Unban in a waiting room, the player's notice and the rejoin block (`waitingRoom/SeatList.tsx`, `useWaitingRoom`, `/api/games/{id}/kick`, `/ban`, `/unban`) → `waiting_room`
- mid-match host participant moderation (Kick, Ban, Unban, Civil Disorder, `ParticipantsAdminSection`, `BannedPlayersList`) → `participant_moderation`
- surrendering a seat (`SurrenderModal`, Game Settings' Surrender, `/api/games/{id}/surrender`, civil disorder in the standings) → `surrender`

**Run only the scenarios that cover your change.** Backend changes count: E2E runs against the real backend, so run the matching scenario when you change API responses, adjudication, phase flow, sandbox, validator or auth behavior (for example adjudication or retreats -> `retreats`, `builds`, `movement`; validator -> `blunder`; sandbox endpoints -> `sandbox`). **Every user-visible change gets screenshots on both desktop (`1440×900`) and phone (`390×844`), always, not only when it looks shared. Capture the same states at both sizes (a second browser context at `390×844` in the same spec, as `openAs(..., true)` in `frontend/e2e/press.spec.ts` sets up, or the feature scenario's phone test), inspect both, and check that desktop and phone stay in sync before opening or updating the PR.** Skip E2E only when nothing a user can see or click could change: docs, comments, refactors fully covered by tests, infra scripts, or internals such as persistence or security headers with no change to responses. Avoid `run --all` unless the change is broad (shared layout, App.tsx state flow, map rendering across phases), because its screenshots cost tokens to read (check `gh pr checks` before assuming CI runs `E2E Tests (Playwright)` — it is skipped whenever the `E2E_TESTS` repository variable is `off`). Look only at the screenshots from the steps your change affects.

Then evaluate the screenshots. The E2E suite exists so that **you** read them. A green Playwright exit only means the scripted clicks worked, not that the UI is right.

1. **Before running**, write down what the affected steps should show (for example, "arrow from Paris to Burgundy, warning badge on both cards, modal lists the self-bounce").
2. Run the scenario, then open the screenshots for those steps with `read_file`. Open them all if the change touches shared layout.
3. **Compare each image to your expectation**, element by element: right provinces and arrows, units and rings drawn cleanly, text not clipped or overlapping, correct phase and turn label, no stray modal or stuck highlight, and correct behavior at the viewport used (`mobile` is 390x844).
4. Check `summary.json` for `consoleErrors` and `pageErrors`.
5. If an image looks wrong, the change fails even though the test passed. Fix it and rerun. If a scenario's script no longer matches the intended behavior, update the spec.
6. For a **new** scenario, capture a screenshot after every meaningful state change, name the steps by what they show, and add Playwright assertions for the critical facts so the run fails loudly as well.
7. **Plan the screenshot set from the issue before you run anything**: the issue's own scenario (if it says "years later", play years on, not one turn), each new action and its undo (View *and* Hide), each on desktop and phone. If no existing step screenshots one of those states, add the steps (section 6).
8. Report what each opened screenshot showed (see section 5). Don't claim a pass for images you didn't open.
9. **Before-screenshots for visual changes to existing UI**: capture the baseline from `origin/main` in a temporary detached worktree instead of stashing:
   - `git worktree add --detach <scratch>\before_wt origin/main`
   - Junction `node_modules` (`cmd /c mklink /J "<scratch>\before_wt\frontend\node_modules" "<repo>\frontend\node_modules"`) and run `npm run build` (~1 s).
   - Run the matching E2E scenario (or, if an unrelated spec is broken on `main`, a scratch Playwright script against `--host 127.0.0.1` with `ALLOW_INSECURE_DEV_AUTH=true`, `ENVIRONMENT=test`, and `ENABLE_MAP_STUDIO=true` when capturing Studio).
   - Remove the junction (`cmd /c rmdir ...`) and `git worktree remove --force <scratch>\before_wt` immediately after copying the images out.

Don't commit `artifacts/`.
## 3. Documentation, contracts & legal freshness (always)

Walk this checklist against `git diff --stat`. Docs describe **systems, features, and cross-component interactions** (with Mermaid diagrams and invariants)—never file-by-file or helper-by-helper inventories.

- **User-facing feature added/changed**: Update or add the matching page in `docs/features/` and index it in `docs/features/README.md` and `docs/README.md`.
- **Runtime, persistence, secrecy, or auth invariant changed**: Update the matching doc in `docs/architecture/` (`runtime-and-infrastructure.md`, `consistency-and-persistence.md`, `secrecy-and-authorization.md`, `identity-and-auth.md`).
- **API endpoints changed/added**: Update both the Endpoint Summary table and detail section of `docs/backend/api-reference.md`.
- **Data models / schemas changed**: Update Pydantic and TypeScript definitions in `docs/architecture/data-models.md`.
- **Adjudication, rule mechanics, or validator rules changed**: Update `docs/backend/adjudicator.md`, `docs/guides/rulebook-reference.md`, or `docs/backend/validator.md`.
- **Frontend layout, map interaction, or state flow changed**: Update `docs/frontend/sidebar-and-controls.md`, `docs/frontend/map-renderer.md`, `docs/frontend/state-management.md`, or `docs/frontend/styling-and-themes.md` (update `docs/frontend/README.md` only when top-level structure changes).
- **Package boundary or top-level directory changed**: Verify `AGENTS.md` §2 and update `docs/backend/README.md` or `docs/frontend/README.md` (no per-helper file lists).
- **Infra, deployment, telemetry, or dev tools changed**: Update `docs/guides/google-cloud-deployment.md`, `docs/guides/observability-and-dashboards.md`, or `docs/guides/development.md`.
- **Privacy, Terms, or trademark impact**: If you log a new id/address, store a new account field or browser key (`traitorous_*`), add a third-party processor, or change upload/content/removal rules, update `PrivacyPolicyPage.tsx` (`docs/features/privacy-policy.md`) or `TermsOfServicePage.tsx` (`docs/features/terms-of-service.md`) and their effective date in the same PR. Never brand anything "Diplomacy" (`docs/guides/trademark-hygiene.md`).
- **Doc hygiene**: Keep each touched doc's `## Contents` TOC and relative links up to date.
- **File size & modularity**: Ensure no touched file grew into a monolith (> 500 lines; follow `.agents/skills/codebase-modularity/SKILL.md`).
- **Test counts**: Never hardcode counts in prose. Put new `test_*.py` files where `docs/backend/README.md` (Running Backend Tests) puts them and verify each file passes standalone.
- **Recording new invariants**: Put a new domain invariant in the matching `docs/architecture/*.md` or `docs/features/*.md` page (and add a short bullet to the relevant `.agents/skills/<name>/SKILL.md` if it is a recurring agent pitfall). Only add to `AGENTS.md` §3 if it applies to every task across the repo, keeping `AGENTS.md` within its CI size budget.

## 4. Migrations

Follow the Migrations rules in `.agents/skills/db-persistence/SKILL.md` (the single copy), and run `python -m pytest backend/tests/unit/test_migrations.py -v`.

## 5. Report

End with: what you ran, what passed, which screenshots you inspected (scenario, step, and what each showed, or "E2E not run, because ..."), and include/link the after-screenshots for any visual or user-facing behavior change. Report anything you could not run (say so, don't imply it passed).

## 6. Keep the checks and these skills current

Verification only stays useful if it grows with the product. **When your change introduces a state, action or path that no existing E2E step captures in a screenshot, add steps that capture it, on desktop and phone, in the same PR.** Usually that means extending the closest scenario: a new button in a flow a spec already walks gets new steps there (both the action and its undo), with a phone page or context for the phone shots. A wholly new screen, modal, phase flow, or sandbox or lobby path gets a new scenario:

1. Add `frontend/e2e/<topic>.spec.ts`, reusing `frontend/e2e/helpers.ts`. A spec makes its own board: a sandbox through `createSandbox` and `openSandbox` (`frontend/e2e/sandbox.ts`), or a match through `createMatch` (`frontend/e2e/match.ts`). There is no shared board to start from. Capture a screenshot at each meaningful step, and use the spec's file name (without `.spec.ts`) as the `ScenarioRecorder` name.
2. Start the file with two header comments: `// @scenario <short name>` and `// @description <one line>`. That is the whole registration. `scripts/e2e_runner.py` discovers specs in `frontend/e2e/`, so `list`, `run <name>` and `run --all` pick it up. Check that `python scripts/e2e_runner.py list` shows it and that it passes.
3. Add it to the scenario mapping in section 2 above and to `docs/guides/development.md`. Don't hardcode a scenario list in `AGENTS.md`; point to `list`.

When a change removes a string, test id or element, delete the assertions that it is absent (`queryByText(...)).toBeNull()`, `not.toContain(...)`, Playwright `toHaveCount(0)`) instead of leaving them behind: once nothing in the source can produce it they always pass. Search the tests for the removed literal. Keep a negative check only when the thing still appears in another state, or when it guards a secret (passcodes, emails, foreign orders, anonymous authors).

Don't add a scenario for something an existing one already walks through. Extend that scenario instead. If a change makes a scenario obsolete or wrong, fix or remove it and update the same lists.

If you hit a recurring mistake or a rule that these skills don't cover (a new invariant, a path that leaked, a check that was missing), add it to the matching skill or `docs/architecture/` / `docs/features/` page in the same PR, and mention it in the PR description. Keep additions short, and delete advice that has gone stale.
