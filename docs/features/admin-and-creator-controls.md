# Admin & Creator Controls

Match creators (hosts) and sandbox owners have administrative tools to correct misclicks, roll back turns, adjust the clock/finalizations, and edit the board directly. Every admin mutation in a multiplayer match is authorized by JWT creator identity, audited in an append-only action log, and broadcast to all connected players.

## Contents

- [Authorization & Scope](#authorization--scope)
- [Turn & Clock Controls](#turn--clock-controls)
- [Atomic Board Editing (`board-edit`)](#atomic-board-editing-board-edit)
- [Audit Log, History Snapshots & Player Acknowledgement](#audit-log-history-snapshots--player-acknowledgement)
- [Invariants](#invariants)
- [Related Docs](#related-docs)

---

## Authorization & Scope

- **Multiplayer matches**: `verify_admin_access()` ([`backend/security/secrecy.py`](../../backend/security/secrecy.py)) requires a valid Supabase JWT whose `user_id` matches the game's `creator_id` (`security.creator.is_creator`; there is no email fallback). Guests and non-creator players receive `401` or `403`. `GET /api/admin/status` calls `await resolve_game(gid)` directly before `require_view_access`, propagating `404` (missing game) and `503` (DB outage) instead of swallowing them into a fallback response.
- **Sandboxes**: Solo sandboxes allow admin actions locally without creator restrictions (except private `sbx_*` hypothetical branches, which belong only to their owning player).
- **Test seeding**: `POST /api/test/seed` is open only with `ENABLE_TEST_SEED_ENDPOINT=1` (or `true`) or `ENVIRONMENT=test` or `development`, and never on a hosted server (`403` otherwise).

---

## Turn & Clock Controls

From the Admin Turn & Clock sidebar (`AdminTurnClockSidebar.tsx`) and settings menu ([`backend/api/admin.py`](../../backend/api/admin.py)):

- **Rollback (`POST /api/admin/rollback`)**: Reverts the board to a selected snapshot index in `GAME_HISTORY`, pops newer snapshots, clears `winner`, `finalized_powers`, and `draw_proposal`, restarts `timer` only if `current.timer` is active (otherwise keeping the snapshot's timer), and records a rollback entry. Rolling back to an `"Admin"` snapshot calls `restore_admin_snapshot` (`backend/api/admin_utils.py`, shared with `POST /api/sandbox/rewind`), applying `admin_resolution.next_season`/`next_year` before validating `next_phase`, recomputing phase-appropriate `builds`/`retreats` and default orders via `reset_phase_state`, and clearing `admin_resolution`. Match settings (`rules`, `timer_settings`) and surrenders (`surrendered_powers`) carry forward from the live game, as they do when the host loads a new scenario: a power that surrendered after the restored turn stays in Civil Disorder, with its restored orders reset to holds.
- **Set Turn (`POST /api/admin/set-turn`)**: Jumps the game's `season`, `year`, and `phase` (useful for testing or correcting phase state), clears `finalized_powers`, `draw_proposal` and `unit_losses`, calls `reset_phase_state(game)` (recomputing `builds` for Adjustments / `retreats` for Retreats, clearing the others, and resetting orders to defaults), clears ephemeral sandboxes, restarts the timer if active, and refreshes diagnostics and simulation preview.
- **Force Adjudicate (`POST /api/adjudicate`)**: Resolves the current phase immediately without waiting for remaining players or the phase clock.
- **Turn Clock overrides ([`backend/api/admin_timer.py`](../../backend/api/admin_timer.py), the sidebar's Turn Clock and Clock Lengths cards)**: In a multiplayer match the host can start, pause (a pause only they can lift), resume, set the time left or the end time (which also ends a vote), nudge a running clock, turn the clock off, and change the match's clock lengths. Each one is logged for the players to acknowledge. The rules are in [Turn Clock: Host Overrides](turn-clock.md#host-overrides).

---

## Atomic Board Editing (`board-edit`)

The Direct Board Editor (`AdminDirectEditSidebar.tsx`) lets a creator stage multiple changes on the map—moving/teleporting units, spawning units, destroying units, and reassigning province ownership—and commit them in a single atomic batch (`POST /api/admin/board-edit`, [`backend/api/admin_units.py`](../../backend/api/admin_units.py)):

```mermaid
sequenceDiagram
    participant Host as Creator UI (Staged Edits)
    participant API as POST /api/admin/board-edit
    participant Store as GAMES[gid] & GAME_HISTORY

    Host->>API: Batch changes + expected_revision / turn
    API->>API: verify_admin_access()
    API->>API: Check expected_revision (board_revision), season, year, phase (409 on mismatch)
    API->>API: Validate terrain, coasts & ownership
    API->>Store: Apply all edits (preserving unimpacted orders), bump state_revision & board_revision, record "Admin" snapshot
    API-->>Host: Viewer-sanitized GameState + per-viewer WebSocket broadcast
```

- **Optimistic concurrency**: `expected_revision` is checked against `GameState.board_revision`, which increments on board/turn changes (adjudication, rollback, `set-turn`, `board-edit`, scenario load) rather than player order submissions or finalizations. If a board/turn change occurred while the creator was staging edits, the server rejects the batch with `409 Conflict` so nothing is silently overwritten; concurrent player orders on unimpacted units are preserved, while `finalized_powers` is cleared so no player resolves on orders they never saw.
- **Terrain & placement rules**: Armies cannot be placed at sea, fleets cannot be placed inland, multi-coast provinces (`STP`, `SPA`, `BUL`) normalize or require valid coasts, and placing two non-dislodged units in the same province is rejected with `400 Bad Request`.

---

## Audit Log, History Snapshots & Player Acknowledgement

Every board edit or turn override records an `AdminActionLogEntry` (`id`, `timestamp`, `actor`, `season`, `year`, `phase`, `summary_lines`, `acknowledged_by`) on `GameState.admin_log` ([`backend/api/admin_utils.py`](../../backend/api/admin_utils.py)):

- **Written by the server**: a board edit's `summary_lines` come from the difference between the board before and after, never from the host's request, so the log cannot misdescribe an edit. In a live multiplayer match, an explicit order override (`is_explicit=True`) submitted for an unchanged foreign unit or Adjustment build slot always logs `Updated order for ...` / `Updated build order for ...` without comparing against that power's hidden order, avoiding a match oracle.
- **Serialized mutations**: `rollback`, `set-turn`, `board-edit`, and `load_scenario` mutate state under `adjudication_lock(gid)`, publish state outside the lock, and return `sanitize_game_state_for_viewer` using `viewer_power_for` after any `await`.
- **Consolidated `"Admin"` history snapshot**: Consecutive admin board edits on the same turn are consolidated into a single `"Admin"` entry in `GAME_HISTORY` with synthesized `BUILD` / `DISBAND` / `MOVE` diff orders so the Turn History view clearly highlights what the creator changed.
- **Player warning & acknowledgement**: Seated players see a warning modal (`AdminActionWarningModal.tsx`) when unacknowledged admin actions exist, and acknowledge them via `POST /api/admin/acknowledge`.

---

## Invariants

- **Never leak identities**: `resolve_admin_actor()` records the verified caller's `actor_id` (a UUID); the `actor` name is resolved from `public.profiles` on the way out and `actor_id` is cleared. `acknowledged_by` stores user ids, seats or `guest`, and `sanitize_admin_log` (`security/secrecy.py`) keeps only the viewer's own id and the nameless tokens, so one player never sees another's.
- **Ephemeral sandbox cleanup**: Any turn rollback or set-turn clears attached `sbx_*` hypothetical branches (`clear_ephemeral_sandboxes_for`) so no player's "what-if" branch survives across a reset.
- **Press is untouched**: Admin rollbacks and board edits never modify or delete `GAME_PRESS`.

---

## Related Docs

- [Consistency & Persistence](../architecture/consistency-and-persistence.md)
- [Secrecy & Authorization](../architecture/secrecy-and-authorization.md)
- [Game Over & Turn History](game-over-and-history.md)
