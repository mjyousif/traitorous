# Diplomacy 1901 Rulebook Reference & Tactical Interpretation

This document provides a direct mapping between the official standard rules of Diplomacy (1901) and their implementation inside this engine's validator (`engine/validator/`) and adjudicator (`engine/adjudicator/`). Orders are resolved by the 2000 rulebook, and where it leaves a case open, [Rulings](../backend/adjudicator.md#5-rulings) says what happens.

## Contents

- [The Great Powers & Starting Positions](#the-great-powers--starting-positions)
- [Rulebook Mechanisms & Engine Behavior](#rulebook-mechanisms--engine-behavior)
- [Winning the Game](#winning-the-game)

---

## The Great Powers & Starting Positions

In 1901, seven Great Powers contest Europe with 22 initial units:

| Power | Starting Armies | Starting Fleets | Home Supply Centers |
| :--- | :--- | :--- | :--- |
| **Austria-Hungary** | `A VIE`, `A BUD` | `F TRI` | Vienna, Budapest, Trieste (3) |
| **England** | `A LVP` | `F LON`, `F EDI` | London, Edinburgh, Liverpool (3) |
| **France** | `A PAR`, `A MAR` | `F BRE` | Paris, Marseilles, Brest (3) |
| **Germany** | `A BER`, `A MUN` | `F KIE` | Berlin, Munich, Kiel (3) |
| **Italy** | `A ROM`, `A VEN` | `F NAP` | Rome, Venice, Naples (3) |
| **Russia** | `A MOS`, `A WAR` | `F STP/SC`, `F SEV` | Moscow, Warsaw, St. Petersburg, Sevastopol (4) |
| **Turkey** | `A CON`, `A SMY` | `F ANK` | Constantinople, Ankara, Smyrna (3) |

A host may instead let the players pick their starting units (*Starting forces: Players pick*). The match then begins with a **Setup** turn: Winter 1900 Adjustments on an empty board, where each country builds an army or fleet in each of its home centers, or waives one and starts a unit short. A center left undecided gets the usual unit from the table above, and a country nobody plays starts as usual. The picks are secret until the turn resolves into Spring 1901. See [Starting forces](../features/new-game.md#starting-forces).

---

## Rulebook Mechanisms & Engine Behavior

### 1. Equal Strength Standoffs (Bounces)
- **Rule**: If two or more units with equal attack strength attempt to enter the same province, none of them succeed. The province remains unoccupied (or occupied by whatever unit was already holding there).
- **Engine Behavior**:
  - The adjudicator flags both units with `bounced = true`, `succeeded = false`.
  - If both units belong to the same power, the validator alerts with `SELF_BOUNCE` before turn execution.

### 2. Head-to-Head Movement vs Passing
- **Head-to-Head Clash**: `A PAR -> BUR` vs `A BUR -> PAR`.
  - Two units attempting to swap positions directly without a convoy bounce unless one possesses superior support.
  - If one has superior support, the inferior unit is **dislodged**.
- **Passing Movement**:
  - Two units can move to each other's territories without conflict if one or both travel via convoy, as they do not meet on the same land route.

### 3. Support Legality
- **Destination Reachability**: A supporting unit only needs to be capable of moving into the *destination* province. It does NOT need to reach the province where the supported unit is originating from.
  - Example: `F IRI` can support `F MAO -> ENG` because `IRI` touches `ENG`, even though `IRI` also touches `MAO`.
- **Engine Behavior**:
  - If a unit orders support into a province it cannot legally reach, the validator raises `ILLEGAL_SUPPORT` (severity: `error`).
  - A support to hold names the supported unit's own province as its target. A support that names the supported unit but no target is incomplete: it is never read as a support to hold, and if the phase resolves with it (a deadline or a forced resolve) the unit simply holds.
  - A support must also name a unit that is there and a move it could make (directly, or an army by convoy through fleets on the board other than the supporter). Otherwise the engine drops the support and the validator raises `ILLEGAL_SUPPORT` (severity: `error`).

### 4. Support Cutting Mechanics
- **Standard Cut**: An attack on a supporting unit cuts its support, reducing the support contribution to 0.
- **The "Target Province" Exemption**: An attack from the very province being attacked by the supported action does **not** cut the support.
  - *Example*: `FRA A BUR S FRA A BEL -> RUH`. If `GER A RUH -> BUR`, RUH's attack does NOT cut `A BUR`'s support!
  - *Exception*: If `RUH` achieves superior strength and actually **dislodges** `A BUR`, the support is cut upon dislodgement.

```mermaid
flowchart TD
    A["A unit giving support is attacked"] --> B{"Does the attack come from the province<br/>the support is aimed at?"}
    B -- no --> Cut["Support is cut (counts 0)"]
    B -- yes --> D{"Is the supporting unit dislodged?"}
    D -- yes --> Cut
    D -- no --> Keep["Support stands"]
    A2["Attack by the supporter's own power"] --> Keep2["Never cuts"]
```
- **Engine Behavior**:
  - Resolved by the rules engine; a cut support comes back with `cut = true` on its resolution.

### 5. Maritime Convoys
- **Convoy Bridges**: Only Armies can be convoyed. Convoys must take place exclusively through `SEA` provinces (not coastal land provinces).
- **Disruption by Dislodgement**: An attack on a convoying fleet does **not** cut its convoy order, unless the fleet is **dislodged**.
- **Engine Behavior**:
  - Resolved by the rules engine: a dislodged convoying fleet breaks the route, and the army does not move unless other fleets still carry it. Before the turn resolves, the validator warns about a missing or broken chain (`BROKEN_CONVOY`), and `engine/reachability/` works out which convoy routes the map offers.

### 6. Self-Dislodgement Prohibition
- **Rule**: A player can never dislodge one of their own units, even if an attack against it is supported with overwhelming force.
- **Engine Behavior**:
  - Enforced by the rules engine, so the attacked unit is never reported `dislodged`.
  - The validator flags this scenario with `FRIENDLY_FIRE`.

### 7. Fall Adjustments & Supply Center Control
- In `Spring`, movements and dislodgements occur, but supply center ownership remains unchanged.
- In `Fall`, any unit occupying a supply center at the conclusion of the movement/retreat phase claims ownership for its Great Power.
- **Engine Behavior**:
  - `adjudicate_turn` (`engine/adjudicator/resolver.py`) takes supply center owners from the rules engine after every phase, and it changes them only at the end of a Fall phase.

### 7a. Territory That Is Not a Supply Center
- Land provinces that are not supply centers have no rules effect, but the map colors them by who last held them.
- A unit that ends a movement or retreat phase (Spring or Fall) in such a province claims it for its power. The province keeps that owner after the unit leaves, until another power's unit ends a phase there. A dislodged unit claims nothing.
- **Engine Behavior**: `engine/adjudicator/territory.py` adds these entries to `ownership` after each movement and retreat phase. `supply_center_owners` strips them wherever `ownership` counts toward builds, standings, victory or who is still in the game.

---

### 8. Missed Orders
Nothing is ordered on a player's behalf:
- A unit with no order holds.
- A dislodged unit with no retreat order disbands, even if it had somewhere to go.
- A build that was not ordered is waived, except in a Setup turn, where it becomes the center's usual starting unit.
- A power that does not choose its required disbands has them chosen by the engine.

Empty seats and surrendered powers follow the same rules, so they never build and their dislodged units always disband. A country the host left out of the match is different: it starts with no units at all, and its home centers are neutral supply centers anyone may take (see [Countries in play](../features/new-game.md#countries-in-play)). Finalizing warns about a unit that would disband or a build that would be lost.

### 9. Turn Clock
This is a house rule for multiplayer matches. The host picks the pace when creating the game, and the clock starts when the host starts the game:

- **Long-term**: every phase runs a set number of whole days (Orders 1 to 7 days, Retreats and Builds 1 to 7 days; 3 / 1 / 1 by default), with no vote. 5 of 7 players can add a day, or pause the clock with its time kept; once every player readies up it picks up with the time it had left.
- **Live**: the rules below. The host picks three vote lengths from 10 to 60 minutes, and Retreats and Builds of 5 to 30 minutes.
- **No clock**: nothing is timed. The host can start a clock later, which runs as a live one.

A live clock runs like this:

```mermaid
stateDiagram-v2
    [*] --> Untimed
    Untimed --> Voting: host starts the clock (Movement)
    Untimed --> Running: host starts the clock (Retreats / Adjustments, fixed length)
    Voting --> Running: a length wins
    Voting --> Paused: pause wins, or nobody votes
    Paused --> Voting: every player readies up
    Running --> Running: 5 of 7 ask → +5 minutes
    Running --> Resolved: time runs out
    Voting --> Resolved: everyone finalizes
    Running --> Resolved: everyone finalizes
    Paused --> Resolved: everyone finalizes
    Resolved --> Voting: next Movement phase
    Resolved --> Running: next Retreats / Adjustments phase
```

- **Movement phases** open with a 60-second vote on the host's three lengths (15, 20 or 30 minutes unless the host picked others), or pause. Orders stay open during it. The vote ends when everyone has voted or the 60 seconds are up. Most votes wins and a tie goes to the longer option, with pause counting as the longest.
- **Retreats and Adjustments** each get their own fixed length with no vote (5 minutes unless the host picked others).
- **Pausing** happens if the vote chooses it or nobody votes. Every player then has to ready up, which opens a new vote.
- **Extending:** 5 of 7 players can add 5 minutes to a running clock, as often as they agree to. With fewer players it scales: 6 need 5, 5 need 4, 4 need 3, 3 need 3, and 2 need 2.
- **Time running out** resolves the phase with whatever players have entered. Anything else follows [Missed Orders](#8-missed-orders).
- **Finishing early** still works: the phase resolves as soon as everyone has finalized, even during a vote or a pause.

Surrendered and eliminated players do not count. The host can still resolve a phase by force. The host can also take over the clock: pause it (players cannot ready up out of a host pause), resume any pause (a long-term game gets back the time it had left), switch between live and long-term, set how long is left or when it runs out (which ends a vote), add or take off minutes, or turn it off. Every such change is shown to the players.

### 10. Orders Become Public Once Resolved
Orders are secret until their phase resolves, then everyone sees them, as when the orders are read out at a table. The turn selector (`TurnChronicle`, in the top bar) shows every resolved phase from the start of the campaign with every nation's orders and how each resolved. The phase being played is never in it.

---

## Winning the Game

The game ends as soon as one power controls 18 of the 34 supply centers. This is checked after Fall resolves, including any Fall retreats, and the Winter adjustments for that year are not played.

### Draws

Instead of playing on to a solo, the powers still in the game may agree to a draw. A draw is unanimous: any player still in the game may propose it, it is shared by every power still in the game, and it ends the game only once every one of them has accepted before the phase resolves. Any one refusal ends the proposal. A power that has surrendered, been eliminated (no supply centers and no units) or has no player has no vote and loses. Supply centers do not matter: this is the "draw including all survivors" rule, so no group of players can hand a draw to a power about to win without its agreement. A draw may be proposed in any phase of a live match.
