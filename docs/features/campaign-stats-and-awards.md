# Campaign Statistics & War Ledger

The Campaign Statistics & War Ledger aggregates tactical, diplomatic, and logistics metrics across a game's resolved turns and awards campaign superlatives. It powers the tabbed War Ledger inside the Game Over modal and is accessible via a dedicated read-only API endpoint.

## Contents

- [When and How Stats Are Computed](#when-and-how-stats-are-computed)
- [Per-Power Metrics & Support Matrix](#per-power-metrics--support-matrix)
- [Supply Center Timeline](#supply-center-timeline)
- [Campaign Awards](#campaign-awards)
- [Openings & Hot Spots](#openings--hot-spots)
- [Stored Record of a Finished Game](#stored-record-of-a-finished-game)
- [Invariants & Access Control](#invariants--access-control)
- [Related Docs](#related-docs)

---

## When and How Stats Are Computed

While a game is being played, campaign stats are computed **on demand** when a client requests `GET /api/history/stats?game_id={id}` ([`backend/api/history.py`](../../backend/api/history.py), served by `campaign_stats()` in [`backend/storage/completed_stats.py`](../../backend/storage/completed_stats.py)). Once a multiplayer match is won, the ledger is read from its stored record instead (see [Stored Record of a Finished Game](#stored-record-of-a-finished-game)). Computing it runs the War Ledger pass in [`backend/engine/stats.py`](../../backend/engine/stats.py) once, with a `GameFactsCollector` ([`backend/engine/stats_extras.py`](../../backend/engine/stats_extras.py)) riding along to gather openings and province heat:

1. The backend resolves the game and lazy-loads its full campaign `GAME_HISTORY` from `public.game_phases` (skipping `"Admin"` override snapshots when counting tactical orders), caching the resulting `CampaignStatsResponse` in `STATS_CACHE` keyed by `result_key(game)` (covers both wins and draws, plus `player_names`, `surrendered_powers`, and `press_count`).
2. Each resolved phase is adjudicated **once** (`compute_anonymous_stats`) to accumulate per-power counters and Supply Center timeline points. The same resolution is handed to any `PhaseCollector` passed in, so extra facts never cost a second adjudication. This anonymous ledger has no player names and no press counted, which is what a finished game's stored statistics record keeps.
3. `with_names_and_press()` then copies the ledger with player names set and, once the game is over (`is_game_over`, covering both solo wins and agreed draws), press counted (re-picking the awards, since press decides Silver Tongue). This step is cheap.
4. The resulting `CampaignStatsResponse` is returned to the frontend `useCampaignStats` hook, which feeds the Overview table, SC Timeline chart, Diplomatic Support Matrix, Openings & Hot Spots tab, and Awards row inside `GameOverModal`.

```mermaid
flowchart LR
    History["GAME_HISTORY (resolved snapshots)"] --> Stats["compute_anonymous_stats() (one adjudication per phase)"]
    Live["Current GameState (final SC counts)"] --> Stats
    Stats -- "each phase + its resolution" --> Facts["GameFactsCollector (openings, moves, province heat)"]
    Stats --> Anon["Anonymous ledger + openings + hot_provinces"]
    Facts --> Anon
    Summary["GAME_SUMMARIES (player display names) + press"] --> Named["with_names_and_press()"]
    Anon --> Named
    Named --> Response["CampaignStatsResponse"]
    Response --> UI["GameOverModal (Awards, Overview, SC Chart, Support Matrix, Openings & Hot Spots)"]
```

---

## Per-Power Metrics & Support Matrix

For every Great Power (`PowerStats`), the engine tracks:

- **Territory & Logistics**: `peak_scs`, `current_scs`, `scs_captured`, `scs_lost`, `units_built` (`armies_built`, `fleets_built`), `builds_waived`, `units_disbanded`, `units_destroyed`, `is_eliminated` (stays `false` while a 0-SC power still has a dislodged unit awaiting a legal retreat), `is_surrendered`.
- **Tactical**: `moves_succeeded`, `moves_bounced`, `move_success_rate`, `self_bounces`, `enemies_dislodged`, `convoys_executed`, `foreign_convoys`.
- **Diplomacy**: `foreign_supports_given`, `foreign_supports_effective`, `foreign_supports_received`, `supports_cut`, `press_messages_sent` (counted after game over from `GAME_PRESS`, including public, private, and anonymous messages), plus directional `support_matrix` (`supporter -> beneficiary -> count`) and `attack_matrix` on `CampaignStatsResponse`.

---

## Supply Center Timeline

`sc_timeline` records a sequence of `SCTimelinePoint` entries starting from the initial board (before the first resolved phase) and recording a checkpoint after each resolved snapshot in `GAME_HISTORY` (deduplicated by `(season, year)` unless a winning turn changes counts), plus the current live `GameState` if it differs. The frontend renders this as a multi-line chart showing each power's rise and fall toward the 18-SC victory threshold.

---

## Campaign Awards

`compute_awards()` ([`backend/engine/stats_awards.py`](../../backend/engine/stats_awards.py)) selects up to **4** `CampaignAward` leaders (requiring a strictly positive count; ties go to canonical `Power` order):

- **Primary awards**:
  - **Kingmaker** (`kingmaker`): Most foreign supports given
  - **Iron Chancellor** (`iron_chancellor`): Most enemy units dislodged
  - **Grand Admiral** (`grand_admiral`): Most convoys executed
  - **Attrition Magnet** (`attrition_magnet`): Most units lost & disbanded
  - **Silver Tongue** (`silver_tongue`): Most press messages sent (public, private, and anonymous; awarded only after game over)
- **Fallback awards** (used if fewer than 4 primary awards have a positive leader):
  - **Imperial Expansionist** (`expansionist`): Most Supply Centers captured
  - **War Industrialist** (`industrialist`): Most units commissioned
  - **Master Tactician** (`tactician`): Most successful offensives

---

## Openings & Hot Spots

The fourth War Ledger tab shows two things gathered by `GameFactsCollector` in the same pass:

- **First-turn openings** (`openings`, one `OpeningPlayed` per power): the power's orders on the game's first Movement turn, written the way the adjudicator writes them (`F STP/SC - BOT`, `A MAR S A PAR - BUR`, `A VEN H`) and sorted, with an unordered unit written as a hold. `engine/openings_index.py` matches them against the map pack's book openings (`maps/<map_id>/openings.json`): an opening matches when all of its orders were played, the most specific match wins, and both names are shown when two book openings share the same orders. A power that gave no explicit order shows "No orders given" (an empty `orders` list), never an all-hold opening, and a turn that matches nothing shows "Off-book". A game whose history does not start on its first turn (one set up mid-game) has no `openings`.
- **Most fought-over provinces** (`hot_provinces`, up to 8 `ProvinceHeat` rows): for each province, the moves into it that bounced, the times its supply centre changed hands, and the units dislodged there, ranked by their total. `"Admin"` snapshots count toward none of them.

---

## Stored Record of a Finished Game

When a phase ends a multiplayer match (`is_game_over` and `is_stats_eligible`: an `mp_` id, not a sandbox or draft, no `bot_` seats), `record_completion` builds a `GameRecord` with `build_game_record` in the same single pass and stores it in `public.game_results` and `public.game_power_results` ([Database](../architecture/database.md)). The record holds the anonymous ledger plus per-power lines (outcome, centres, orders, openings, move counts, support and attack pairs) for the global statistics. It warms `STATS_CACHE` too, so the Game Over modal does not adjudicate again.

```mermaid
flowchart LR
    Win["_resolve_phase: winner"] --> Record["record_completion()"]
    Record --> Build["build_game_record() (one pass)"]
    Build --> Queue["mark_result() -> PENDING_RESULTS"]
    Build --> Cache["STATS_CACHE (named ledger)"]
    Queue --> Flush["persist_game() -> record_game_result RPC"]
    Read["GET /api/history/stats"] --> Hit{"STATS_CACHE fresh?"}
    Hit -->|"No"| Stored["stored_ledger(): queued record or game_results row"]
    Stored -->|"fresh"| Named["with_names_and_press()"]
    Stored -->|"missing or stale"| Rebuild["build_game_record() again, re-queue, persist"]
    Rebuild --> Named
    Unwin["Rollback / scenario reset (sync_summary)"] --> Remove["mark_result_removed() -> DELETE game_results"]
```

- **Freshness**: a stored ledger is served while its `(phase_count, winner, record_version)` matches the game; otherwise the game is recorded again. A game won before records existed is recorded the first time someone opens its ledger, or by `scripts/backfill_game_results.py`.
- **Un-winning**: an admin rollback or `POST /api/scenario` removes the record; winning again writes a new one, so a game never counts twice.
- **Deleting**: the record stays, detached from the game (`game_id` set to NULL), so finished games keep counting after they are gone.
- The public [Statistics page](game-stats.md) adds up these records across every finished game (`global_game_stats`).
- Profiles read stored per-power rows in one batch (`stored_power_lines` in `backend/api/users.py`) and fall back to `get_completed_game_stats` only when a record is missing or stale (see [Global Search & User Profiles](search-and-profiles.md)).

---

## Invariants & Access Control

- **Resolved turns only**: Stats never read unrevealed live-turn `orders` from `GameState`, so inspecting `/api/history/stats` mid-match cannot leak another player's current-turn plans. Similarly, `press_messages_sent` and the `silver_tongue` award are only populated once the game is over (`is_game_over`, solo wins and agreed draws), so mid-match stats calls never leak private or anonymous press volume.
- **One adjudication per phase**: anything else derived from history (openings, province heat, a finished game's statistics record) is a `PhaseCollector` on the War Ledger pass, never a second replay.
- **Records are anonymous**: a stored record never holds a user id, email or player name (`game_results_ledger_anonymous_check` refuses a ledger that names one). Names and press counts are added per request, after the view-access check.
- **View access**: `_resolve_accessible_game()` (`api/history.py`) enforces `require_view_access` (including passcode checks on private matches) and rejects ephemeral `sbx_*` private sandboxes (`404`).

---

## Related Docs

- [Game Over & Turn History](game-over-and-history.md)
- [Data Models & Schemas](../architecture/data-models.md)
- [REST API Reference](../backend/api-reference.md)
