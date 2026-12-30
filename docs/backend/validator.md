# Pre-Flight Validator & Sanity Checks (`validator/`)

The validator package (`backend/engine/validator/`) runs in real time on every order dispatch and before turn finalization. It serves two distinct functions:
1. **Rule Legality Checking**: Prevents invalid orders that violate game mechanics.
2. **Tactical Blunder Detection ("Sanity Checks")**: Proactively warns players when an order is technically legal, but strategically self-destructive, mismatched, or incomplete.

The validator is **phase-aware**, adjusting its checks dynamically for **Movement**, **Retreats**, and **Winter Adjustments**.

> **Pre-storage guard (`422`) vs. legality validation**: Before an order is stored, `services/order_guards.py` rejects orders whose type does not match the active phase (`validate_order_phase`, after authorization) or whose fields exceed 64 characters (`validate_order_lengths`) with HTTP `422`. Well-formed but tactically illegal orders are stored, surfaced here as `ValidationIssue` diagnostics, and resolved as `HOLD`.

| Module | Checks |
| :--- | :--- |
| `orchestrator.py` | `validate_orders` runs the checks for the current phase, always in the same order |
| `issues.py` | `IssueCollector` numbers issues as they are found (`issue_<n>_<code>`) and keeps only `target_power`'s |
| `retreats.py` | Retreat destinations and two retreats into one province |
| `adjustments.py` | Build and disband quotas, unused builds |
| `legality.py` | Movement, one unit at a time: destinations, coasts, convoys, unconfirmed orders |
| `supports.py` | Movement, one support order: the supporter's reach, the supported unit exists and could make the move (`supported_move_problem`), matched or foreign, friendly fire |
| `diagnostics.py` | Movement, across units: self-bounces, bounces off your own units, direct swaps |
| `convoys.py` | `has_active_convoy_chain`, whether ordered fleets connect an army's origin to its target |

```mermaid
flowchart TD
    In["validate_orders(units, orders, phase, builds, retreats,<br/>target_power, include_unassigned_warnings, topology)"] --> C["IssueCollector(target_power)"]
    C --> P{phase}
    P -- Retreats --> R["retreats.validate_retreats<br/>destinations · two retreats into one province · unassigned"]
    P -- Adjustments --> A["adjustments.validate_adjustments<br/>build homes · quotas · unused builds · disbands owed"]
    P -- Movement --> L["legality.check_unit_orders<br/>per unit: destinations · coasts · convoys · unconfirmed"]
    L --> D["diagnostics.check_friendly_bounces<br/>across units: self-bounces · own occupied · swaps"]
    L -.uses.-> CV["convoys.has_active_convoy_chain"]
    L --> S["supports.check_support_order<br/>supporter reach · supported unit exists and can reach · matched / foreign"]
    R --> Out["ValidationIssue[] (target_power's only)"]
    A --> Out
    D --> Out
    Out --> Where{"called from"}
    Where -->|"every order change"| Refresh["refresh_diagnostics_and_simulation → GameState.issues"]
    Where -->|"POST /api/finalize"| Fin["gatekeeper (section 3)"]
```

## Contents

- [1. Diagnostic Issue Codes & Severities](#1-diagnostic-issue-codes--severities)
- [2. Phase-Specific Validation Logic](#2-phase-specific-validation-logic)
- [3. Pre-Finalization Gatekeeper](#3-pre-finalization-gatekeeper)

---

## 1. Diagnostic Issue Codes & Severities

| Code | Severity | Phase | Description | Trigger Condition |
| :--- | :--- | :--- | :--- | :--- |
| `ILLEGAL_MOVE` | `error` | Movement / Retreats | Movement impossible due to terrain, coast, non-adjacency, or invalid convoy | Army moving to sea, Fleet moving inland, non-adjacent destination without convoy, `via_convoy` on a fleet/inland army/pair without a connected stationed sea-fleet path, or retreating to illegal province. |
| `ILLEGAL_SUPPORT` | `error` | Movement | Support the engine would refuse | The supporter could not legally move into the target itself; no unit stands in the supported province (`aux_unit_origin`); or, for a support to move, the supported unit could not make that move this turn: not adjacent, a fleet inland, a fleet on the wrong split coast (`F SPA/NC` cannot reach `LYO`), or an army with no chain of fleets on the board (any power's, never the supporter itself, which cannot support and convoy at once) to carry it. Only unit positions are read, never the supported unit's order, so a foreign unit gets this error instead of the `UNMATCHED_SUPPORT` note and nothing about its plans leaks. |
| `ILLEGAL_CONVOY` | `error` | Movement | Invalid convoy fleet, origin or destination, or a fleet on no route between them | Convoy orders require a Fleet in a `SEA` province carrying an Army from a `COAST` province to a different `COAST` province (never a `SEA` water tile, inland province, or the Army's own origin). The fleet must be on some sea route between the two coasts that crosses no sea twice; the route may be any length. |
| `VOID_SUPPORT_SELF` | `error` | Movement | Unit attempting to support itself | A unit ordered to support its own position or move. |
| `SELF_BOUNCE` | `warning` | Movement / Retreats | Friendly units moving/retreating to the same province or swapping without a convoy | Two friendly units attack or retreat to the same province with equal strength, causing a mutual bounce, or two friendly units swap adjacent provinces without an active friendly convoy chain. |
| `SELF_OCCUPIED_BOUNCE`| `warning` | Movement | Moving into province occupied by friendly holding unit | Moving into a territory held by a friendly unit that is not vacating. |
| `FRIENDLY_FIRE` | `warning` | Movement | Friendly attack on own holding unit | Supporting an attack against a friendly unit (cannot dislodge own piece). A support to hold (`aux_unit_origin == target`) attacks nothing and never raises it. |
| `UNMATCHED_SUPPORT` | `warning` / `info` | Movement | Supported action differs from unit's actual order (friendly), or foreign support reminder | For friendly units: warning if supporter ordered `S A PAR -> BUR`, but `A PAR` is ordered to `HOLD` or `MOVE GAS`. For foreign units: informational note (`info`) reminding that support depends on the foreign power ordering matching moves (foreign orders are never inspected during planning to preserve Fog of War). |
| `BROKEN_CONVOY` | `warning` / `info` | Movement | Army moving via convoy without active convoy fleet, disconnected/incomplete fleet chain, or foreign convoy reminder | For friendly units: warning if army ordered `MOVE via convoy` (including explicit `via_convoy` on an adjacent coastal move) without an active friendly fleet chain, if a fleet convoys an army that is not moving, or if stationed/friendly sea fleets do not form an unbroken chain through the convoying fleet. For foreign units/links: informational note (`info`) reminding that convoy depends on foreign orders matching. |
| `UNASSIGNED_UNIT` | `warning` | All Phases | Unit left on unconfirmed default order | Unit has not had its order manually confirmed, a dislodged unit would disband, or build/disband quota remains unfulfilled prior to finalization. |
| `EXCESS_ADJUSTMENTS` | `error` | Adjustments | More builds or disbands ordered than allowed | More `BUILD` or `DISBAND` orders are stored for a power than its Winter Adjustments quota permits (`count` / open `homes`). |

---

## 2. Phase-Specific Validation Logic

### 1. Movement Phase
1. **Adjacency & Coast Match**: Fleets must follow coastal reachability; split coasts (e.g., `STP/NC` vs `STP/SC`) are strictly enforced.
2. **Convoy Path Verification**: Armies moving across sea bodies—or adjacent coastal armies explicitly marked `via_convoy`—must have a connected stationed sea-fleet path (otherwise `ILLEGAL_MOVE` `error`) and an active friendly convoy chain (otherwise `BROKEN_CONVOY` `warning`, or `info` if a foreign fleet could bridge it). `via_convoy` on a fleet or inland army always emits `ILLEGAL_MOVE` (`error`).
3. **Supported Move Reachability**: A support names a unit that is on the board, and a support to move names a move that unit could make: directly, or for an army by convoy through fleets on the board other than the supporter. The rules engine refuses any other support, so the validator reports it as `ILLEGAL_SUPPORT` (`error`). The check reads positions only, the same for every viewer.
4. **Friendly Standoffs & Bounces**: Pre-computes attack strength (base 1 + supports) to warn if two units of the same power will bounce each other in the destination.

### 2. Retreat Phase
When units are dislodged during combat resolution:
1. **Unassigned Retreat**: A dislodged unit starts on a default `DISBAND`, so until it is confirmed an `UNASSIGNED_UNIT` warning says it will disband unless ordered to retreat.
2. **Missing Destination**: If ordered to `RETREAT` without specifying an eligible destination.
3. **Illegal Retreat Destination / Coast**: If the target is not on the unit's list of retreats, because it is occupied, was the origin of the dislodging attacker (unless that came by convoy), or was a standoff province in the preceding movement phase; or if a fleet retreats to a split-coast province without a coast or to an unreachable coast (`ILLEGAL_MOVE`).
4. **Mutual Retreat Clash**: If two dislodged units of the same power are ordered to retreat into the exact same province.

### 3. Winter Adjustments Phase
Compares supply center count against active units:
1. **Disband Deficit & Cap**: If `units > supply_centers`, the power must order `DISBAND` on `units - supply_centers` units. If fewer disbands are selected, an `UNASSIGNED_UNIT` warning indicates how many more units must be disbanded, and that the game otherwise disbands the units farthest from home. If more `DISBAND` orders are stored than `abs(count)` (or any when `count >= 0`), an `EXCESS_ADJUSTMENTS` error is emitted even before finalization (`include_unassigned_warnings=False`).
2. **Build Quota & Location**: If `supply_centers > units`, builds (`BUILD`) are only permitted up to the quota (`min(count, len(homes))`) and strictly in the power's vacant **home supply centers**. If more `BUILD` orders are stored than the power is allowed, an `EXCESS_ADJUSTMENTS` error is emitted.
3. **Unused Builds**: Every build slot starts on a default `WAIVE`. While a power has unused builds and at least one slot it has not decided on, an `UNASSIGNED_UNIT` warning says how many would be lost, never counting a slot waived on purpose. Ordering the builds, or choosing `Waive` on purpose, clears it. On a Setup turn (`validate_orders(..., year=)` sees Adjustments before the map's start year) the message says an unpicked center gets its usual starting unit instead of being waived.

---

## 3. Pre-Finalization Gatekeeper

When a player clicks **Finalize Orders** (`POST /api/finalize`), the engine verifies all submitted moves for the active nation:

```python
power_issues = validate_orders(
    game.units,
    game.orders,
    include_unassigned_warnings=True,
    target_power=req.power,
    phase=game.phase,
    builds=game.builds,
    retreats=game.retreats,
    topology=get_topology(game.map_id),
)

blocking_issues = [i for i in power_issues if i.severity != IssueSeverity.INFO]
if blocking_issues and not req.force:
    refresh_diagnostics_and_simulation(game)
    return FinalizeResponse(
        finalized=False,
        requires_confirmation=True,
        issues=power_issues,
        state=sanitize_game_state_for_viewer(game, req.power),
    )
```

1. If any error or warning exists (including `UNASSIGNED_UNIT`), finalization is paused. `info` notes (foreign support and convoy reminders) never block.
2. The UI intercepts `requires_confirmation: true` and opens **`SanityCheckModal.tsx`**.
3. The user can either:
   - Click **"Go Back & Revise Orders"** to modify orders.
   - Click **"Fix Order"** on an issue card to jump directly to the unit.
   - Click **"Yes, I'm Sure — Finalize Anyway"**, which resubmits `POST /api/finalize` with `force: true`.
4. On a successful finalize every order of the power is marked `is_explicit`, so the defaults it accepted count as chosen, except the units of a power that still owes winter disbands.
