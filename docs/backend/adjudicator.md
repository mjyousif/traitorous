# Tactical Adjudication Engine (`adjudicator/`)

The adjudication engine (`backend/engine/adjudicator/`) evaluates orders, manages phase transitions, and resolves tactical movements, combat conflicts, support cuts, maritime convoys, bounces, dislodgements, retreats, and winter supply center builds/disbands under standard Diplomacy rules.

The rules themselves come from [`zond/godip`](https://github.com/zond/godip), a Go library. `godip-bridge/` wraps it in a small program that runs beside the backend, and `backend/engine/godip/` is the client that talks to it.

## Contents

- [1. Engine Architecture & Integration](#1-engine-architecture--integration)
- [2. The `godip-bridge` Program](#2-the-godip-bridge-program)
- [3. Phase Resolution Cycle](#3-phase-resolution-cycle)
- [4. Legal Orders](#4-legal-orders)
- [5. Rulings](#5-rulings)
- [6. Simulation Preview vs. Commit Adjudication](#6-simulation-preview-vs-commit-adjudication)
- [Orders Nobody Gave](#orders-nobody-gave)
- [7. Standard Tactical Invariants Enforced](#7-standard-tactical-invariants-enforced)

---

## 1. Engine Architecture & Integration

`adjudicate_turn` sends one phase to `godip-bridge`: the map, the units, the orders and who owns the supply centers. The answer says what became of every unit and what follows. The Python side words that answer for players and never decides a battle itself.

| Module | Holds |
| :--- | :--- |
| `resolver.py` | `adjudicate_turn`, which asks the bridge to play a phase and builds the `SimulationResult`, plus `compute_current_builds` and `compute_open_retreats`, which ask what a winter or retreat phase on a given board has to settle |
| `context.py` | `ResolutionContext`: the units, orders and outcome of a phase, and the results it adds to (resolutions, summary lines, new units) |
| `movement.py`, `retreats.py`, `adjustments.py` | For each phase, the readback into resolutions and units (`resolve_*`). `adjustments.py` also picks the builds and disbands that count when a power ordered too many (`counted_adjustments`) and words civil disorder disbands; putting a power into civil disorder is `engine/order_utils.put_into_civil_disorder` |
| `territory.py` | `supply_center_owners` (what the engine and every count of centers sees), `claim_occupied_territory` (non-center land taken by the last unit standing in it) and `displayed_owners` (what the board colors, including unclaimed home land) |
| `engine/godip/protocol.py` | The questions the app asks the bridge (`adjudicate`, `phase_options`, `validate_map`) and its answers as objects (`PhaseOutcome`, `UnitOutcome`) |
| `engine/godip/process.py` | `BridgeProcess`: finds the program, starts it, asks it, and starts it again if it dies |

The flow:

```mermaid
flowchart TD
    GS["GameState<br/>season · year · phase<br/>units · orders · ownership · retreats"]
    GS -->|"adjudicate_turn()<br/>supply centers only · Setup slots filled ·<br/>only builds and disbands that count"| ASK["godip.protocol.adjudicate()"]
    ASK -->|"one line of JSON"| BR["godip-bridge<br/>builds the map's graph · checks each order ·<br/>plays the phase with godip"]
    BR -->|"one line of JSON"| OUT["PhaseOutcome<br/>an outcome per unit · units built · supply centers ·<br/>next phase · adjustments · winner"]
    OUT -->|"resolve_movement / resolve_retreats / resolve_adjustments"| RES["OrderResolution per unit<br/>summary lines · new_units"]
    OUT -->|"supply centers + claim_occupied_territory()"| OWN["new_ownership"]
    OUT --> NEXT["next_season / year / phase<br/>builds · retreats · winner"]
    RES --> SR["SimulationResult"]
    OWN --> SR
    NEXT --> SR
```

---

## 2. The `godip-bridge` Program

The bridge reads one JSON request per line from its standard input and answers each with one line on its standard output. It opens no port.

| Request | Answer |
| :--- | :--- |
| `adjudicate` | The board after a phase, what became of each unit and its order, and the phase that follows |
| `phase_options` | What each power owes in winter, and the empty neighbors each dislodged unit could go to |
| `validate_map` | Every reason a map cannot be played (see [Map Data & Topology](map-data.md#what-the-rules-engine-checks)) |

**Every request carries the whole map and board**, and the bridge keeps nothing between them. That makes a restart harmless, and a custom map needs no setup before its first turn.

**`BridgeProcess` runs it.** The first question starts the program, and later ones go to the same process, one at a time behind a lock. If it has died, the client starts another and asks again, once; a second failure raises `GodipError`. There is no background thread. A program that is stuck ends itself after 20 seconds, which the client then sees as a death. When nobody can answer, a turn stays as it was: a phase is committed and recorded in the history only after the bridge has resolved it, and a clock that ran out pauses.

**Where it is found.** `GODIP_BRIDGE_BIN`, else `godip-bridge/bin/` (where `scripts/build_bridge.py` puts it), else the `PATH`. If there is none, `GodipUnavailableError` says how to build it. A running backend keeps the program it started with, so restart it after a rebuild.

| Go package | Holds |
| :--- | :--- |
| `internal/server` | Reads requests and writes answers. A panic in one request is that request's error, not the end of the program |
| `internal/board` | `nodes.json` as a godip graph, and the checks of `validate_map` |
| `internal/turn` | One file per phase (`movement.go`, `retreats.go`, `adjustments.go`), which orders are legal (`legal.go`, `route.go`), what became of each unit (`outcome.go`), the calendar and victory (`calendar.go`), and the rulings that differ from godip's (`rulings.go`, `cycle.go`, `disorder.go`) |
| `internal/notices` | Prints the licenses of the Go code in the program, for `/third-party-notices/godip-bridge.txt` |

`go test ./...` in `godip-bridge/` plays the Diplomacy Adjudicator Test Cases (DATC) that come with godip on this app's own `europe_1901` map, along with the rulings below.

---

## 3. Phase Resolution Cycle

The engine manages standard Diplomacy phase progression:

```mermaid
stateDiagram-v2
    direction LR
    SM: Spring Movement (S‹Y›M)
    SR: Spring Retreats (S‹Y›R)
    FM: Fall Movement (F‹Y›M)
    FR: Fall Retreats (F‹Y›R)
    WA: Winter Adjustments (W‹Y›A)
    [*] --> SM
    SM --> SR: a dislodged unit can retreat
    SM --> FM: nobody can
    SR --> FM
    FM --> FR: a dislodged unit can retreat
    FM --> WA: nobody can
    FR --> WA
    WA --> SM: year + 1
    FM --> [*]: a power wins
    FR --> [*]: a power wins
```

Supply centers change hands only after a Fall phase (Fall Movement, or Fall Retreats when there is one), which is also when a winner can be declared. A winter in which no power owes a build or a disband is skipped. One in which only empty seats or surrendered powers owe something is still a phase, but it plays out at once in a live match because nobody has a decision to make.

### 1. Movement Phase (`Movement`)
- Units execute `HOLD`, `MOVE`, `SUPPORT`, or `CONVOY`.
- Contested destinations result in bounces (standoffs) unless a unit has superior uncut support.
- If a defending unit is overpowered by a superior attack force, it is **dislodged** and the engine transitions to **Retreats**.
- If nobody was dislodged, or no dislodged unit has anywhere to go, the Retreats phase is skipped automatically. A unit with nowhere to go is destroyed at once.

### 2. Retreat Phase (`Retreats`)
- Only dislodged units receive orders: either `RETREAT` to an eligible adjacent province or `DISBAND`.
- Valid retreat destinations:
  - Must be reachable by the unit type (Army vs Fleet / Coast).
  - Must be unoccupied.
  - Must **not** be the province from which the dislodging attack originated, unless the attacker came by convoy.
  - Must **not** have been contested by a standoff (bounce) during the preceding movement phase.
- If two dislodged units retreat to the same province, both bounce and are disbanded automatically.

The movement phase works out this list for each dislodged unit, and it is kept in `GameState.retreats` until the retreat phase is played.

### 3. Winter Adjustments Phase (`Adjustments`)
- Occurs each winter following Fall resolution.
- Compares each power's controlled Supply Centers (SCs) to its current surviving unit count:
  - **Surplus SCs (`SC > Units`)**: Power may order `BUILD` (Army or Fleet) in vacant home supply centers up to the difference.
  - **Deficit SCs (`SC < Units`)**: Power must order `DISBAND` (anywhere on board) until unit count equals SC count.
  - **Balanced (`SC == Units`)**: No adjustments required.

---

## 4. Legal Orders

Whether an order is legal depends only on the board, never on what anyone else ordered. An illegal order is not played: the unit holds, and its resolution says "Illegal ... order rejected".

| Order | Written with | Legal when |
| :--- | :--- | :--- |
| `HOLD` | | Always |
| `MOVE` | `target`, and `target_coast` for a fleet | The unit borders the target, or it is an army and fleets on the board connect the two shores, whatever those fleets were ordered to do. A fleet that can reach two coasts of a province has to name one; if it can reach only one, it goes there |
| `MOVE` with `via_convoy` | `target` | An army whose origin and target are connected by fleets on the board |
| `SUPPORT` | `aux_unit_origin` (where the supported unit stands) and `target` (where it is going, or the same province to support it to hold) | The supporter could move into the target itself, and the supported unit is there and could make that move. A fleet cannot support an army that only it could carry |
| `CONVOY` | `aux_unit_origin` (where the army stands) and `target` | The fleet is at sea, on some chain of fleets between the two shores that crosses no sea twice |
| `RETREAT` | `target`, and `target_coast` for a fleet | The place is on the unit's list of retreats |
| `BUILD` | `origin` (a home center), `unit_type`, and `origin_coast` for a fleet | The power has a build left and the center is its own and empty. No coast is guessed: a fleet in a center with split coasts needs one |
| `DISBAND`, `WAIVE` | | The unit is dislodged or its power owes a disband; the power has a build to waive |

A move with no target, or a support or convoy that lacks the other unit or the target, is an unfinished draft and never legal. So a half-written order cannot break a game or a deadline, a draft that names only the supported unit is never taken for a support to hold, and the campaign statistics do not count it as a support given.

**A convoy may take any route.** A long chain is as good as a short one, and a fleet that arrives on the board never makes someone else's convoy illegal.

**Three places judge orders, and they have to agree.** `engine/reachability` offers orders, `engine/validator` warns about them while a player is still choosing, and the bridge plays them. `backend/tests/unit/engine/test_godip_parity.py` holds every order that could be written on a set of boards against all three, for every phase. The only difference it allows is listed at the top of that file: an army may be sent across the sea, and a fleet may offer to carry one, while fleets are still missing on the way. The validator warns about that, and the unit holds if the phase resolves so.

`engine/order_notation.py` writes an order as text (`A PAR - BUR`). The rules engine never reads that text. It names the moves of `openings.json` and of the played-move statistics.

---

## 5. Rulings

godip plays by the 2000 rulebook. These are the points where the rulebook leaves room or the bridge overrules godip. `godip-bridge/internal/turn` has a test for each.

| Situation | What happens |
| :--- | :--- |
| An army borders its target, and its own country's fleet is ordered to convoy it there | It goes by sea. If the convoy falls through it crosses the border instead, unless its order says "via convoy" and a whole chain of fleets was ordered to carry it |
| Only foreign fleets are ordered to convoy such an army | It crosses the border, unless its order says "via convoy", so nobody can be carried off by a rival |
| The convoy of such an army falls through, but the army would have saved it by crossing the border | The army stays, since either way contradicts itself |
| A convoyed army attacks a unit that supports an attack on a fleet its convoy needs | It does not cut that support |
| Any other convoy that depends on its own result | The convoy fails and the army stays, cutting nothing (Szykman's rule) |
| Two units attack each other over their border | All support for one counts in its defense, even support from the other's own country |
| The attacker came by convoy | The unit it dislodged may retreat to where it came from |
| A power owes disbands and does not choose them | It loses the units farthest from its home centers first, then fleets before armies, then in alphabetical order of province. An army may cross any space on the way home, a fleet only where it can sail |
| A power reaches the map's `victoryCenters` | It wins after a Fall phase, if it also has more centers than any other power and more than it had before |

---

## 6. Simulation Preview vs. Commit Adjudication

`resolver.adjudicate_turn()` is a pure function: it resolves one phase from the units, orders and ownership it is given and returns a `SimulationResult`. It never touches `GameState`. What differs is who calls it and what they do with the result:

1. **Preview**: `refresh_diagnostics_and_simulation` (`engine/order_utils.py`) runs it after every order change and stores the result in `GameState.preview`, and `sanitize_game_state_for_viewer` rebuilds that preview per viewer from what they may see. The `SimulationResult` holds:
     - `resolutions`: Per-unit outcomes (`succeeded`, `bounced`, `cut`, `dislodged`, `dislodged_by`, `attack_strength`, `defense_strength`, `reason`).
       - In a movement phase, `reason` follows the outcome the bridge reports. A void support or convoy says what the other unit did not do, a dislodgement is never hidden behind a cut, bounce or void, and a dislodged supporter, bounced mover or void order names the province the attack came from.
     - `summary`: Human-readable result lines.
     - `new_units` and `new_ownership`: The board after the phase. Supply centers come from the bridge, so they change hands only when it says so (after a Fall phase).
     - `next_season`, `next_year`, `next_phase`: What phase will follow.
     - `builds` / `retreats`: Available build counts and retreat paths.
     - `winner`: The power these orders would make the winner, if any. Only a commit ends the game.
2. **Commit**: `execute_adjudication` (`services/turn_service.py`) runs it on the real orders and applies the result to the authoritative `GameState`:
   - Advances `season`, `year`, and `phase`, and replaces `units` and `ownership`.
   - Records the units powers lost without ordering a disband in `unit_losses` (`engine/unit_losses.py`). When the next phase plays out at once because nobody is involved in it, its losses are added to the same list.
   - After every movement and retreat phase, gives each land province that is not a supply center to the power whose unit stands in it (`territory.py`, `claim_occupied_territory`). The bridge only ever receives supply centers (`supply_center_owners`).
   - Clears finalized order rosters and updates `turn_history`.

Between resolving a phase and applying the result, `execute_adjudication` saves a snapshot of the phase as it began, with every power's orders, in `public.game_phases` (and `GAME_HISTORY`). Admin rollback restores from it, and `GET /api/history/{index}` runs a snapshot through `adjudicate_turn` again to show players what happened. Adjudication is deterministic, so that gives back exactly the original result, also for games saved before the turn selector existed.

One exception: a turn resolved before the switch to godip (December 2026) was played by `python-diplomacy`, and is replayed by godip like any other. The two differ on a few rulings about convoys, retreats and support against one's own unit, and on how they word void orders, so such a turn can show another result than the one that was played. The boards before and after it are stored and stay as they were.

`python-diplomacy` could also, very rarely, let a unit retreat onto another. If a stored game still has two units in one place, the bridge plays with the first of them and destroys the other in the next movement phase or winter.

---

## Orders Nobody Gave

`create_default_orders` in `backend/engine/order_utils.py` decides what happens to anything left unordered, and it follows the rulebook. Empty seats, surrendered powers and players who run out of time all get the same result:

| Phase | Left unordered | Result |
| :--- | :--- | :--- |
| Movement | Any unit | Holds |
| Retreats | A dislodged unit | Disbands, even if it had somewhere to go |
| Adjustments | A build | Waived, so nothing is built |
| Adjustments | A required disband | The engine removes a unit by its civil disorder rules |
| Setup (Adjustments before the start year) | A build | The center's usual starting unit (`engine/setup_turn.fill_unpicked_setup_slots`, called by `adjudicate_turn`); only an explicit `WAIVE` leaves it empty |

## 7. Standard Tactical Invariants Enforced

1. **Self-Dislodgement Prohibition**: A player cannot dislodge their own unit, even with superior support.
2. **Support Cutting Exception ("Don't Cut via Target")**: An attack by Province B against Province A does not cut Province A's support into Province B unless Province A is dislodged.
3. **Civil Disorder for Surrendered Powers**: Units belonging to surrendered powers hold passively, never provide support, build nothing, and auto-disband if dislodged or down in supply centers. Any retreat or build chosen before surrendering is dropped.
4. **The Engine Owns the Board**: Every position, dislodgement and supply center comes from the bridge's answer. An order it finds illegal is reported with `succeeded: false` and a "rejected" reason, and is never applied. `test_final_positions_always_match_the_engine` compares final positions with the bare answers over random turns.
5. **Game End**: On a win `adjudicate_turn` sets `winner` and keeps `next_season`, `next_year` and `next_phase` on the deciding phase, because no phase follows. Committing it sets `GameState.winner`, after which `POST /api/adjudicate` returns `409`. A rollback or scenario reset reopens the game.
