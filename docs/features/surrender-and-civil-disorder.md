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

- **Surrender** is in the game settings menu in the top bar (desktop and phone). It opens a dialog naming the country and match, saying that its units will stand down to `HOLD` and its seat will be freed, with two choices: **Surrender (Spectate)** and **Surrender & Leave Game**.
- **Leave** is in a game's menu in the lobby (the featured game and the other games strip). Before Start it simply frees the seat ("Vacate & Leave Lobby"); there is nothing to surrender.
- **A surrendered seat that stays** sees a read-only board, like a spectator's: compact rows, a map that takes no orders, and a disabled footer button reading **Units in Civil Disorder** (**Civil Disorder** on a phone). Its [Hypothetical Mode](sandbox-and-hypothetical-mode.md) copy is still theirs to play with.
- **Everyone else** sees a line in the turn history ("… has formally surrendered! … Civil Disorder", or "… has vacated their seat …"), and the standings mark the power **Civil Disorder**.

## Ways Out of a Match

```mermaid
flowchart TD
    S{"Match state"} -- "pregame (waiting room)" --> P["Leave: seat freed<br/>no Civil Disorder<br/>host leaving passes the role on"]
    S -- "active" --> A{"Which action?"}
    A -- "Surrender (Spectate)" --> SS["surrendered_powers += power<br/>seat kept, marked surrendered"]
    A -- "Surrender & Leave" --> SL["surrendered_powers += power<br/>seat removed"]
    A -- "Leave" --> L["seat removed<br/>(put_vacated_powers_into_civil_disorder)"]
    SS --> CD["Civil Disorder"]
    SL --> CD
    L --> CD
    S -- "finished (winner or draw)" --> H["Leave: seat stamped hidden_at<br/>game leaves My Games only"]
```

| Action | Route | Seat afterwards | Country |
| :--- | :--- | :--- | :--- |
| Leave before Start | `POST /api/games/{id}/leave` | Freed | Untouched: the game has not begun |
| Surrender (Spectate) | `POST /api/games/{id}/surrender` `leave: false` | Kept, `surrendered` and `surrendered_at` set | Civil Disorder, in `surrendered_powers` |
| Surrender & Leave | `POST /api/games/{id}/surrender` `leave: true` | Freed | Civil Disorder, in `surrendered_powers` |
| Leave mid-match | `POST /api/games/{id}/leave` | Freed | Civil Disorder |
| Leave a finished game | `POST /api/games/{id}/leave` | Kept, stamped `hidden_at` | Untouched |
| Delete account | `DELETE /api/account` | Live seats freed as leaving does | Civil Disorder ([Account Deletion](account-deletion.md)) |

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
- **A player who surrendered and stayed keeps the seat as it is.** Opening the game again (a game link, Resume) re-enters it through `join`, which leaves `surrendered`, `surrendered_at` and `joined_at` unchanged, so surrendering cannot be undone by reloading.
- A surrendered power has no vote in a draw and no say in the clock's votes, and it never blocks the turn.

## How the Match Carries On

- **The turn does not wait for a surrendered or empty seat.** Leaving and surrendering unfinalize the power, then check `everyone_is_ready`; if the leaver was the last one the match was waiting for, the phase resolves at once ([Giving & Finalizing Orders](orders-and-finalizing.md#when-the-turn-resolves)).
- **The clock is refreshed**, so a vote or extension no longer counts the power that left ([Turn Clock](turn-clock.md)).
- **Press stays.** A surrendered player who stays still holds the seat, so they keep its threads. A player who leaves has no seat, so they see only what a spectator sees: the public box. What a new player taking a surrendered seat can read is still open (#669).

## Invariants

- **Only a different player taking the seat ends Civil Disorder.** Re-entering one's own surrendered seat changes nothing.
- **A surrendered seat's live board is read-only** on the client (`utils/workspaceReadOnly.ts`), and the server refuses its orders, finalizing and unfinalizing (`reject_if_surrendered`).
- **Civil Disorder never moves, retreats or builds.** It holds, disbands or waives, and drops any order the player had chosen.
- **Leaving a finished game never vacates a seat or changes the board.**
- **Before Start there is nothing to surrender**: leaving only frees the seat.

## Related Docs

- [Game Over & Turn History](game-over-and-history.md): victory, draws and leaving a finished game.
- [Spectating](spectating.md): watching, and claiming a free seat.
- [Account Deletion](account-deletion.md): what deleting an account does to its seats.
- [Adjudicator](../backend/adjudicator.md): how Civil Disorder disbands are resolved.
- [Rulebook Reference](../guides/rulebook-reference.md#8-missed-orders): missed orders, empty seats and surrendered powers.
