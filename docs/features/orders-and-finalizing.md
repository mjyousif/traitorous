# Giving & Finalizing Orders

Each turn a player gives every unit they hold an order: hold, move, support or convoy in a Movement phase; retreat or disband in a Retreats phase; build, disband or waive in Winter Adjustments. They give them on the map or in the order panel, see problems with them as they go, and press **Finalize** when they are done. In a multiplayer match the turn resolves by itself once everyone it is waiting for has finalized. This page explains how those pieces fit together across the client and server. The controls themselves are described in [Sidebar & Controls](../frontend/sidebar-and-controls.md#right-sidebar-tactical-command--orders-macrosidebartsx) and [Map Renderer](../frontend/map-renderer.md#click-to-order-interaction-modes).

## Contents

- [What the Player Sees](#what-the-player-sees)
- [Giving an Order](#giving-an-order)
- [Defaults: What Happens to an Unordered Unit](#defaults-what-happens-to-an-unordered-unit)
- [Warnings and Errors](#warnings-and-errors)
- [Finalizing](#finalizing)
- [When the Turn Resolves](#when-the-turn-resolves)
- [Invariants](#invariants)
- [Not Yet](#not-yet)
- [Related Docs](#related-docs)

## What the Player Sees

- **The order panel** (the right sidebar on a wide screen, the pull-up sheet on a phone) has a header with the power, its counts and the phase's instruction, a card per unit (or a build slot per vacant home centre in winter), and a footer with **Clear All**, **Finalize** (or **Unlock** once finalized) and, in a solo sandbox, **Resolve**.
- **The map** takes the same orders: click a unit, then a lit province. The floating unit menu (a docked bar on a phone) switches between Move, Hold, Support and Convoy.
- **Diagnostics** sit on each card: red errors, amber warnings and grey notes, with a count on the collapsed rail and the phone sheet's peek.
- **The preview** draws what would happen if everyone else held: arrows that advance, bounce or are cut. It is a guess, never a resolved phase.
- **Spacing** in Display Settings picks full cards (Normal) or one-line rows (Compact); see [Display Settings](display-settings.md).

A player commands only their own seat's units. Another power's units are locked on the map, except in a sandbox, in [Hypothetical Mode](sandbox-and-hypothetical-mode.md), or for a host using Edit Board ([Admin & Creator Controls](admin-and-creator-controls.md)). A spectator or a surrendered seat sees a read-only panel ([Spectating](spectating.md), [Surrender & Civil Disorder](surrender-and-civil-disorder.md)).

## Giving an Order

```mermaid
sequenceDiagram
    participant UI as Order panel / map
    participant API as POST /api/order or /api/orders/batch
    participant V as Validator & preview
    participant WS as Game socket

    UI->>API: order {unit, type, target, turn}
    API->>API: game started? not over? same turn?<br/>caller holds the unit's seat? not surrendered?
    API->>API: type allowed in this phase? fields ≤ 64 chars?
    API->>API: store order, unfinalize the power
    API->>V: refresh_diagnostics_and_simulation
    V-->>API: issues + preview
    API-->>UI: GameState (masked for the caller)
    API--)WS: broadcast, one masked copy per viewer
```

- **One order or many.** A click sends `POST /api/order`. Opening a book opening, using a move suggestion or Clear All sends one atomic batch (`POST /api/orders/batch`, `POST /api/orders/clear-all`).
- **Picking an order type opens the order; it does not fill it in.** Move, Support and Convoy start with no destination, so nothing is drawn until the player picks one, and the validator reports the order as incomplete until then. Hold, Disband and Retreat are complete at once.
- **Only legal choices are offered.** The selects and lit provinces come from the server's reachability (`unit_options`: direct moves, convoy routes, valid supports), so the client never works out adjacency itself.
- **Split coasts.** A fleet moving to, or built on, a split-coast province picks its coast (`STP`, `SPA`, `BUL`).
- **Winter Adjustment caps.** In Winter `Adjustments`, choosing more `BUILD`s or `DISBAND`s than a power is owed reverts the least recently chosen pick back to `WAIVE` or `HOLD` (across both single orders and batches), and a toast names the slot or unit that was cleared.
- **Changing any order unfinalizes the power.** A finalized player who edits an order is back to drafting and has to finalize again.
- **Each request names the turn.** An order for a turn that has already resolved is refused, so a slow click never lands on the next turn.

## Defaults: What Happens to an Unordered Unit

The server keeps a default for every unit and build slot (`create_default_orders`), marked `is_explicit: false`, and follows the rulebook ([Missed Orders](../guides/rulebook-reference.md#8-missed-orders)): nothing is moved, retreated or built on a player's behalf.

| Phase | Default | Shown in the panel as |
| :--- | :--- | :--- |
| Movement | `HOLD` | An unconfirmed hold |
| Retreats | `DISBAND` | `NO ORDER · Disbands unless it retreats`, no button pressed |
| Adjustments (builds) | `WAIVE` | An empty slot, no tab pressed |
| Adjustments (disbands owed) | Units chosen by the adjudication library | The disband count still owed |

A default is shown as unordered until the player picks it (`isChosenDisband`, `isChosenWaive`), so it never looks like a choice the player made. Finalizing marks every order of the power explicit: the defaults the player let stand count as chosen. The exception is a winter with disbands still unpicked (`engine/order_utils.confirm_orders`): the units left undecided stay undecided, because the game will choose among them, so **Keep Unit** and the Retained pill light only for a unit kept by choice or once every disband is picked (`disbandsSettled`, `isUnitKept`).

## Warnings and Errors

The validator (`backend/engine/validator/`) runs after every order change and again when finalizing. It reports only the caller's own power's problems, and it never reads another power's orders, so it cannot leak them.

- **Errors**: an order the rules forbid (a move to a province the unit cannot reach, a support it could not give, a convoy by a fleet not at sea). The order is stored and reported; at resolution it is played as a hold.
- **Warnings**: legal but probably a mistake (two of your own units bouncing, attacking your own unit, a support that does not match the supported unit's order, a broken convoy chain, a unit left on its default).
- **Notes**: reminders that a support or convoy for another power depends on that power's orders. They never block.

On a Compact row a warning is folded behind a ⚠ button; errors and notes show at once. The full list of codes is in [Validator](../backend/validator.md#1-diagnostic-issue-codes--severities).

## Finalizing

```mermaid
flowchart TD
    F["Finalize<br/>POST /api/finalize"] --> V{"errors or warnings<br/>for this power?"}
    V -- "yes, not forced" --> M["Sanity check dialog:<br/>Go Back · Fix Order · Finalize Anyway"]
    M -- "Finalize Anyway (force: true)" --> F
    V -- "no, or forced" --> E["mark every order explicit<br/>add power to finalized_powers"]
    E --> R{"everyone_is_ready?"}
    R -- yes --> A["execute_adjudication"]
    R -- no --> W["wait; others see who is left"]
```

- **The sanity check.** If anything but notes remains, the server answers `requires_confirmation` with the issues, and the client opens the sanity check dialog. **Fix Order** jumps to the unit; **Finalize Anyway** sends the request again with `force: true`. The dialog belongs to the board: leaving it (the browser's Back button included) closes the dialog, and an answer that arrives after the player left does not open it.
- **A Setup turn** (a game whose players pick their starting forces) fills any undecided build slot with the centre's usual unit before finalizing, so only an explicit Waive leaves a home centre empty ([New Game](new-game.md)).
- **Unlock** (`POST /api/unfinalize`) takes the power back out of `finalized_powers` so the player can keep editing.
- **Who has finalized is public**: the standings and the clock popover show it, but never what was ordered.

## When the Turn Resolves

- **Multiplayer**: the match resolves by itself once every power it is waiting for has finalized (`services/readiness.everyone_is_ready`). It waits for powers that are seated, not surrendered and have a decision to make: units in a Movement phase, a dislodged unit in Retreats, builds or disbands owed in Adjustments. A power owed builds with every home centre occupied is not waited for. The check runs after each finalize, and after a player leaves or surrenders.
- **Units lost without being asked** are named to their owner. Resolving a phase records each unit that was destroyed with no retreat, bounced in its retreat, left without a retreat order, or disbanded by the game in winter (`engine/unit_losses.py`, `GameState.unit_losses`). The toast for the new phase says so, and the order panel keeps the notice until the next phase resolves. A disband the player ordered is never listed.
- **A phase nobody is involved in** (a Retreats or Adjustments phase with no seated player owing anything) plays out at once. A Movement phase always waits, so a match with nobody left playing never runs on.
- **The clock** can also resolve a phase at its deadline; it never holds one back ([Turn Clock](turn-clock.md)).
- **Solo and saved sandboxes, and Hypothetical Mode**, resolve when the player presses **Resolve** (`POST /api/adjudicate`). In a live match only the host can force-resolve, and that is logged ([Admin & Creator Controls](admin-and-creator-controls.md)).
- **Once only.** `execute_adjudication` holds the game's lock and checks the board is still on the turn the caller meant to resolve, so a finalize, a deadline and a host's click arriving together resolve the phase once.

## Invariants

- **A caller sees hidden orders only for a seat they hold.** Every order response and broadcast goes through `sanitize_game_state_for_viewer`; another power's orders read as `HOLD` until their phase resolves.
- **Only a seat's holder orders, clears or finalizes for it** (`verify_power_authorization`). The host has no override except logged admin actions.
- **A malformed order is refused; an illegal one is played as a hold.** A type the phase does not take, or a field over 64 characters, answers `422` before it is stored. A well-formed but illegal order is stored, reported and resolved as a hold.
- **Defaults are never choices.** Nothing retreats, builds or moves for a player who did not order it, and the client never shows a default as picked.
- **No turn action before Start.** Orders, finalizing and resolving answer `409` in the waiting room (`reject_if_not_started`).

## Not Yet

- **Show/hide orders toggle** (#670): a switch to hide the order arrows on the map is requested, not built.
- **Animation between turns** (#65): units jump to their new provinces when a phase resolves.

## Related Docs

- [Sidebar & Controls](../frontend/sidebar-and-controls.md): the order panel's layout and every control.
- [Map Renderer](../frontend/map-renderer.md#click-to-order-interaction-modes): click-to-order modes and the unit menu.
- [Validator](../backend/validator.md): every issue code and the finalize gatekeeper.
- [Adjudicator](../backend/adjudicator.md): how a phase is resolved.
- [Rulebook Reference](../guides/rulebook-reference.md): the rules the orders follow.
- [Secrecy & Authorization](../architecture/secrecy-and-authorization.md): order masking and seat checks.
