# Surrender, Leaving & Civil Disorder

A player can give up their country in the middle of a match, either staying to watch or leaving altogether, and a seat can be empty because nobody took it or its player left. In each case the country's units keep standing on the board in **Civil Disorder**: they hold, give no support, build nothing and disband when they have to. This page explains the ways a power ends up there, what its units do, who can bring it back, and how leaving differs before a match starts, during it and after it ends.

## Contents

- [What the Player Sees](#what-the-player-sees)
- [Ways Out of a Match](#ways-out-of-a-match)
- [What Civil Disorder Does](#what-civil-disorder-does)
- [Coming Back](#coming-back)
- [How the Match Carries On](#how-the-match-carries-on)
- [Invariants](#invariants)
- [Related Docs](#related-docs)

## What the Player Sees

- **Surrender** is in the game settings menu in the top bar (desktop and phone). It opens a dialog naming the country and match, saying that its units will stand down to `HOLD`, its seat will be freed, and surrender is final (the surrenderer cannot take a seat in that match again unless the host lifts the ban), with two UI choices: **Surrender (Spectate)** and **Surrender & Leave Game**. Both call the same `surrender` action.
- **Release Seat / Hide / Delete** are in a game's menu in the lobby (the featured game and the other games strip). Before Start it frees the seat ("Release Seat"); after the match finishes it hides it from "My games" ("Hide"); on a saved sandbox it deletes the study ("Delete").
- **A surrendered player who chooses to watch** becomes a **spectator** immediately: they see only what a spectator sees (`SpectatorBar`, public press only, no orders, no Hypothetical Mode, and no Claim button while banned). Any ephemeral Hypothetical Mode branch (`sbx_*`) they had open is deleted, while saved sandboxes (`saved_*`) belong to their account and are kept.
- **Everyone else** sees a line in the turn history ("… has formally surrendered! … Civil Disorder"), and the standings mark the power **Civil Disorder**.

## Ways Out of a Match

```mermaid
flowchart TD
    S{"Match state"} -- "pregame (waiting room)" --> P["Release Seat: seat freed<br/>no Civil Disorder<br/>host leaving passes the role on"]
    S -- "active / waiting" --> A["Surrender (Watch or Leave)<br/>surrendered_powers += power<br/>seat freed, ban recorded"]
    A --> CD["Civil Disorder"]
    S -- "finished (winner or draw)" --> H["Hide: seat stamped hidden_at<br/>game leaves My Games only"]
```

| Action | Route | Seat afterwards | Country |
| :--- | :--- | :--- | :--- |
| Release seat before Start | `POST /api/games/{id}/release-seat` | Freed | Untouched: the game has not begun |
| Surrender (Watch or Leave) | `POST /api/games/{id}/surrender` | Freed; ban recorded in `public.game_bans` (and legacy `surrendered_participants`) | Civil Disorder, in `surrendered_powers` |
| Lift ban (host) | `POST /api/games/{id}/unban` | Still free (`lifted_at` / `ban_lifted_at` stamped) | Unchanged until claimed |
| Hide a finished game | `POST /api/games/{id}/hide` | Kept, stamped `hidden_at` | Untouched |
| Delete a saved sandbox | `DELETE /api/games/{id}` | Deleted | N/A |
| Delete account | `DELETE /api/account` | Live seats freed as vacating does | Civil Disorder ([Account Deletion](account-deletion.md)) |

- **Only the seat's holder** can surrender or leave it (`require_seat_holder`). Surrender is refused with `409` before Start.
- **A match left with fewer than two players** drops back from `active` to `waiting`. It keeps its board and still hides each player's orders.
- **An empty match is deleted** once its last player leaves after Start. Before Start it goes only when the host is the one leaving, since a host may wait without a seat.
- **A finished game is never deleted by leaving.** Its seats stay in every player's history and career stats ([Game Over & Turn History](game-over-and-history.md)).
- **A pending draw** loses the power that left or surrendered, and the proposal is withdrawn ([Draws](game-over-and-history.md#draws)).

## What Civil Disorder Does

`put_into_civil_disorder` resets the power's orders at once, dropping anything the player had already chosen, and from then on the power is never sent another order:

- **Movement**: every unit holds. It gives no support and convoys nothing, but it can still be supported by others and still defends its province.
- **Retreats**: a dislodged unit disbands.
- **Adjustments**: the power builds nothing (every slot is waived). If it has more units than centres, the adjudication library disbands the surplus by its civil-disorder rule, and the result reads "Auto-disbanded … (civil disorder deficit)".

An empty seat that nobody ever claimed behaves the same way, because nobody ever gave its units orders. A country the host left out of the game is different: it has no units and no seat ([New Game](new-game.md)).

## Coming Back

- **Only a different player taking the seat brings a power out of Civil Disorder.** Claiming a free seat (from the lobby, a game link, or the Watching bar's **Claim**) removes the power from `surrendered_powers`, and its new player gives orders from the next click and shares a running clock at once (votes, extensions, pauses and ready-ups).
- **A surrendered or banned player cannot take a seat in that match again** (as their old country or any other) unless the host lifts their ban (`POST /api/games/{id}/unban`). Voluntary surrenderers can still spectate (even a private match without re-entering the passcode), while host-banned players lose the `seated_or_host` passcode bypass.
- **Surrendered hosts keep host powers** (the creator check is independent of holding a seat).
- A surrendered power has no vote in a draw and no say in the clock's votes, and it never blocks the turn.

## How the Match Carries On

- **The turn does not wait for a surrendered or empty seat.** Surrendering unfinalizes the power, then checks `everyone_is_ready`; if the surrenderer was the last one the match was waiting for, the phase resolves at once ([Giving & Finalizing Orders](orders-and-finalizing.md#when-the-turn-resolves)).
- **The clock is refreshed**, so a vote or extension no longer counts the power that surrendered ([Turn Clock](turn-clock.md)).
- **Press & Hypothetical Mode.** Because surrender frees the seat, the surrenderer becomes a spectator and sees only the public press box (never the old seat's private threads). Any ephemeral Hypothetical Mode branch (`sbx_*`) for that seat is evicted; saved sandboxes (`saved_*`) belong to the player's account and are kept.

## Invariants

- **Surrender is final (no mid-match seat-switching).** One `surrender` action always frees the seat, puts the power in Civil Disorder, and bars the surrenderer from claiming any seat in that match unless the host lifts the ban (`ban_lifted_at`). Once a match has started (any status but `pregame`, so also one that dropped below two players and reads `waiting`), `POST /api/games/{id}/join` rejects switching directly to another open seat with `409 Conflict` (directing the player to surrender first).
- **A finished match gives out no seats.** `join` answers `409` for an empty country once the game is over; a player can still re-enter the seat they hold.
- **A surrendered player has spectator visibility only**: no orders, no seat press, no draw vote, and no Hypothetical Mode.
- **Civil Disorder never moves, retreats or builds.** It holds, disbands or waives, and drops any order the player had chosen.
- **Hiding a finished game never vacates a seat or changes the board.**
- **Before Start there is nothing to surrender**: `release-seat` only frees the seat (`release-seat` on a live match returns `409` pointing to `surrender`).

## Related Docs

- [Game Over & Turn History](game-over-and-history.md): victory, draws and leaving a finished game.
- [Spectating](spectating.md): watching, and claiming a free seat.
- [Account Deletion](account-deletion.md): what deleting an account does to its seats.
- [Adjudicator](../backend/adjudicator.md): how Civil Disorder disbands are resolved.
- [Rulebook Reference](../guides/rulebook-reference.md#8-missed-orders): missed orders, empty seats and surrendered powers.
