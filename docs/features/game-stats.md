# Global Statistics Page (`/stats`)

A public page with numbers across every finished multiplayer match: which countries win, the moves players make most, the provinces fought over hardest, and who supports or attacks whom. Anyone can read it, signed in or not. It is opened from **Statistics** in the account menu (right under Account Settings, shown to guests too) or directly at `/stats`.

## Contents

- [What Counts](#what-counts)
- [Sections](#sections)
- [Data Flow](#data-flow)
- [Caching and Failure](#caching-and-failure)
- [Invariants & Privacy](#invariants--privacy)
- [Related Docs](#related-docs)

---

## What Counts

- Only games with a stored record ([Stored Record of a Finished Game](campaign-stats-and-awards.md#stored-record-of-a-finished-game)): won multiplayer matches (`mp_`), public and private. Sandboxes (`solo_`, `saved_`, `sbx_`), drafts, the default board, dev seeds and games with `bot_` seats never get a record.
- A deleted game's numbers stay. Its record loses its `game_id` and nothing on the page links back to it.
- A rollback or scenario reset that takes a game's winner away removes its record, so the page stops counting it.
- One map at a time (`map_id`, default `europe_1901`).

## Sections

| Section | What it shows |
| :--- | :--- |
| Totals | Finished games, average length in years, average movement turns, orders given |
| Country Results | Per country: games, win rate, survival (the winner and every survivor), elimination, average final and peak centres, average game length |
| Common Moves | The most-played explicit moves per country and season (top 5) |
| Hot Spots | A heatmap of the map (`ProvinceHeatmap`): every province coloured by bounces, captures or dislodgements per finished game on the map, picked with a toggle, light where it happens most, grey where fewer than 3 games are behind it; hovering or tapping a province reads out its rate and count. Under it, the most-bounced provinces, most-captured supply centres and most dislodgements (top 10 each) |
| Alliances & Rivalries | A country × country matrix of supports (or attacks) per game, in the War Ledger's look |
| Openings | Locked with "Openings unlock at 300 finished games (N so far)" until 300 games are logged; then each country's most-played first-turn orders with their book names (every name when two book openings share the orders) |

Any row built from fewer than **3** games is hidden, and until 3 games exist the page shows only the count ("Statistics appear once 3 games have finished"). With no games it says none have finished yet.

## Data Flow

```mermaid
flowchart LR
    Page["GlobalStatsView (/stats)"] -->|"GET /api/stats/global?map_id="| Api["api/stats.py"]
    Api --> Cache{"GLOBAL_STATS_CACHE[map_id]<br/>same RESULTS_GENERATION<br/>and under 10 min?"}
    Cache -->|"Yes"| Page
    Cache -->|"No, persistence on"| Rpc["load_global_sums()<br/>global_game_stats(p_map_id) RPC"]
    Cache -->|"No, persistence off"| Mem["sum_records(RESULTS_BY_GAME + DETACHED_RESULTS)"]
    Rpc --> Shape["shape_global_stats()<br/>rates, top-N, 3-game floor, 300-game openings gate"]
    Mem --> Shape
    Shape --> Api
```

- The SQL function returns raw grouped sums only (`GlobalSums`); Python does the rates and top-N lists, so the same shaping runs whether the sums came from Postgres or from `sum_records` with persistence off.
- The heatmap divides each province's count by every finished game on the map, not by the games the province saw (`heatScale.ts`). A province is only recorded in a game when something happened there, so its own `games` would rank a province with one bounce in three games level with one bounced into every game.
- Openings are named with `engine/openings_index.opening_names`, the same matcher the War Ledger uses.

## Caching and Failure

- The shaped page is cached per map with the `RESULTS_GENERATION` it was built from. Writing, removing or detaching a record bumps the generation, so the next read rebuilds the page. A 10-minute TTL is a safety net.
- Responses carry `Cache-Control: public, max-age=60`.
- If Supabase cannot be read, the last cached page is served stale; with none cached the endpoint answers `503` and the page offers **Try Again**.

## Invariants & Privacy

- **Invariant**: Nothing on the page names a game or a player. Records hold no user ids or names, the response has no game ids or room codes, and every row is built from at least 3 games, so a single private game cannot be picked out.
- **Invariant**: `global_game_stats` is executable by the service role only; browsers read the page through the backend.

## Related Docs

- [Campaign Statistics & War Ledger](campaign-stats-and-awards.md): the per-game ledger and how records are written.
- [Database](../architecture/database.md#key-schema-design-choices): the SQL function.
- [API Reference](../backend/api-reference.md#detailed-specifications-statistics): `GET /api/stats/global`.
- [Data Models](../architecture/data-models.md): `GlobalSums` and `GlobalStatsResponse`.
