# Turn Clock (Phase Timer)

Multiplayer matches can run an optional shared phase clock (`GameState.timer`). The host picks the match's **pace** on the new game page (issue #436): **Live** (players vote on each Movement phase's length), **Long-term** (every phase runs a set number of days, with no vote) or **No clock**. Both clocks have supermajority extensions and pause/ready-up. The host can override all of it (issue #393): pause, resume, set the time left or the end time, nudge, turn it off, and change the lengths. Because Cloud Run scales to zero, the clock uses absolute UTC timestamps evaluated on client requests rather than a server-side background loop.

## Contents

- [Pace: Live, Long-term or No Clock](#pace-live-long-term-or-no-clock)
- [Clock Lifecycle & Stages](#clock-lifecycle--stages)
- [Movement Voting, Fixed Phases & Extensions](#movement-voting-fixed-phases--extensions)
- [How Deadlines Are Enforced Without an In-Process Timer](#how-deadlines-are-enforced-without-an-in-process-timer)
- [Host Overrides](#host-overrides)
- [UI Presentation (`PhaseTimerWidget`)](#ui-presentation-phasetimerwidget)
- [Invariants](#invariants)
- [Related Docs](#related-docs)

---

## Pace: Live, Long-term or No Clock

`TimerSettings.mode` ([`backend/domain/game_state.py`](../../backend/domain/game_state.py)) holds the pace. The host picks it in the new game page's **Pace** card (`components/newGame/sections/PaceSection.tsx`), the request's `clock` (`CreateGameRequest.clock`) carries it, and the clock starts when the host presses **Start** in the waiting room ([`backend/api/waiting_room.py`](../../backend/api/waiting_room.py)), never before.

| Pace | What runs | The page offers | Extension |
| :--- | :--- | :--- | :--- |
| **Long-term** (`long`, the page's default) | Orders (`movement_minutes`), Retreats (`retreat_minutes`) and Builds (`adjustment_minutes`) each run a set length from the moment the phase starts. No vote. | 1 to 7 whole days each; default 3 / 1 / 1 | +1 day |
| **Live** (`live`) | A vote on each Movement phase's length, then the winner; Retreats and Builds run their own lengths. | Exactly 3 vote lengths from 10 to 60 minutes in steps of 5 (default 15/20/30); Retreats and Builds 5 to 30 minutes in steps of 5 (default 5). Pause and +5 min are always offered. | +5 min |
| **No clock** (`off`) | Nothing: turns resolve once everyone is ready. A clock the host starts later from Turn and Clock Settings runs as a live one. | | |

`check_new_game` ([`backend/services/game_setup.py`](../../backend/services/game_setup.py)) refuses (`422`) any length the page does not offer. The host can set others later in **Clock Lengths**. A request with no `clock` (an API caller that predates the page) gets **No clock**. A game saved before #436 loads as **Live**, its old `fixed_phase_minutes` becoming both `retreat_minutes` and `adjustment_minutes`. The page shows the pace in **At a glance**, and so does the waiting room.

A long-term game has two requests while its clock runs, both needing the same 5/7 supermajority (`extensions_needed`): **+1 day**, and **Pause** (`POST /api/games/{game_id}/timer/pause`). A pause keeps the time the phase had left (`PhaseTimer.seconds_left`); once every player with units readies up, the clock picks up with that time, not a fresh length. The pause request is refused (`409`) in a live game, which pauses by vote when a phase starts.

---

## Clock Lifecycle & Stages

The clock starts at the host's Start, or later, when the host starts it via `POST /api/games/{game_id}/timer/start` ([`backend/api/turns.py`](../../backend/api/turns.py)). Once started, `GameState.timer` (`PhaseTimer`) transitions through three stages ([`backend/engine/phase_timer.py`](../../backend/engine/phase_timer.py)):

```mermaid
stateDiagram-v2
    [*] --> Voting: Live: clock starts / Enter Movement / All ready from Paused
    [*] --> Running: Long-term: every phase / Retreats & Adjustments
    Voting --> Running: All players vote OR vote window expires (vote lengths)
    Running --> Paused: Long-term: enough players ask to pause (time left kept)
    Paused --> Running: Long-term: all players ready (with the time left)
    Voting --> Paused: Vote tallies to 'pause' (or nobody votes)
    Paused --> Voting: All active players mark Ready (not a host pause)
    Voting --> HostPaused: Host pauses
    Running --> HostPaused: Host pauses
    HostPaused --> Voting: Host resumes (Movement)
    HostPaused --> Running: Host resumes (Retreats/Adjustments) or sets a time
    Paused --> Running: Host sets a time
    Voting --> Running: Host sets a time (ends the vote)
    Running --> [*]: All powers finalize OR deadline expires -> Adjudicate turn
    Running --> [*]: Host turns the clock off (untimed)
```

---

## Movement Voting, Fixed Phases & Extensions

- **Active clock players (`timer_players`)**: Only seated, non-surrendered powers in an active match (`status == "active"`) that still have units or Supply Centers vote on and share the clock. Whenever a player joins, leaves, or surrenders, `settle_timer()` prunes stale votes/requests and immediately settles if everyone remaining now agrees.
- **Clock lengths (`GameState.timer_settings`, `TimerSettings`)**: Each match keeps its own pace and lengths: `mode`, the vote's options (`vote_minutes`, 1 to 3 distinct lengths, default 15/20/30 minutes), the vote window (`vote_window_seconds`, default 60), a long-term game's Orders (`movement_minutes`), and the Retreats (`retreat_minutes`) and Adjustments (`adjustment_minutes`) clocks. `phase_minutes(game)` picks the length for the phase being played, or `None` for a live Movement phase, which opens a vote. The host changes them; see [Host Overrides](#host-overrides).
- **Movement phase (`POST /api/games/{game_id}/timer/vote`, `voting` -> `running` / `paused`)**: Opens a vote lasting `vote_window_seconds` on the match's `vote_minutes` or `'pause'`. A vote copies those lengths into `PhaseTimer.vote_minutes` when it opens, and a vote for anything else is refused (`400`). Most votes wins; ties break toward the **longer** option (`pause` is longest); if nobody votes, the game pauses.
- **Retreats & Adjustments (`running`), and every long-term phase**: Skip voting and start a clock of the phase's own length.
- **Extensions (`POST /api/games/{game_id}/timer/extend`)**: While `running`, players can request an extension of `TimerSettings.extend_minutes`: **+5 minutes** live, **+1 day** long-term. Once `len(extend_requests) >= extensions_needed` (a 5/7 supermajority: `max(1, ceil(len(players) * 5 / 7))`), `deadline` advances by that much and `extend_requests` clears.
- **Pause requests (`POST /api/games/{game_id}/timer/pause`, long-term only)**: While `running`, players toggle a pause request (`pause_requests`). At `extensions_needed` the clock pauses, keeping `seconds_left`.
- **Ready-up (`POST /api/games/{game_id}/timer/ready`)**: While `paused` by players, they toggle ready; once all `timer_players` are ready, `resume_clock` runs: a long-term game gets back the time it had left, a live one opens a fresh Movement vote (or restarts a Retreats/Adjustments clock). A host pause (`host_paused`) refuses ready-ups (`409`).
- **Never holds a phase back**: If all required powers finalize their orders before the deadline, the phase still adjudicates immediately.

---

## How Deadlines Are Enforced Without an In-Process Timer

`PhaseTimer.deadline` is an absolute Unix epoch timestamp (`time.time() + seconds`), mirrored to `public.multiplayer_games.next_timer_at` (`running` and `voting` stages) and `public.multiplayer_games.deadline` (`running` stage only). `tick_timer(game)` checks `has_expired(timer, time.time())` whenever:

1. A client's `PhaseTimerWidget` reaches `0:00` and sends `{"type": "refresh"}` over the WebSocket.
2. Any client connects to `/ws/games/{game_id}` or loads `GET /api/game`.
3. Every minute while overdue matches exist, Supabase `pg_cron` + `pg_net` invokes `POST /api/internal/tick-deadlines` (authorized via `INTERNAL_TICK_SECRET`) to wake Cloud Run, adjudicate expired `running` phases or settle expired `voting` windows, and unload cold state while keeping `GAME_SUMMARIES` updated.

```mermaid
sequenceDiagram
    participant P as Player / Browser
    participant Cron as Supabase pg_cron
    participant API as FastAPI (turns / seats / internal)
    participant Clk as phase_timer (tick_timer)
    participant Adj as execute_adjudication

    alt Player clock action (vote / extend / pause / ready)
        P->>API: POST /api/games/{id}/timer/...
        API->>API: require_timer_player (lacks_summary 403, seat authz first)
        API->>Clk: Update timer state & settle if complete
    else Timed match refills from waiting (2+ players)
        P->>API: POST /api/games/{id}/join
        API->>Clk: start_phase_clock() if timer is None & mode != off
    else Countdown hits 0:00 or offline match overdue
        P->>API: WS {type: refresh} (1.0s cooldown)
        Cron->>API: POST /api/internal/tick-deadlines (Bearer secret)
        API->>Clk: tick_timer() checks has_expired(deadline)
        Clk->>Adj: Resolve expired running phase (under lock)
    end
```

For the full infrastructure rationale (Cloud Run `min_instance_count = 0`, `cpu_idle = true`, DB-gated `pg_cron`, and 25-second heartbeats), see [Runtime & Infrastructure Model](../architecture/runtime-and-infrastructure.md).

---

## Host Overrides

The host runs these from **Wrench → Administrator → Turn and Clock Settings**, in its **Turn Clock** and **Clock Lengths** cards (`PhaseClockSection.tsx`). The override routes are admin routes under `/api/admin/timer/` (named by `?game_id=`, like rollback and set-turn) in [`backend/api/admin_timer.py`](../../backend/api/admin_timer.py); Start stays with the players' routes. They take only the host (`verify_admin_access`), refuse sandboxes and finished games (`409`), and each one adds an `[ADMIN OVERRIDE]` line to the turn history and an entry to the admin action log, which every other player acknowledges in the admin warning modal.

| Action | Route | What it does |
| :--- | :--- | :--- |
| Start | `POST /api/games/{game_id}/timer/start` | Starts a clock in a match that has none (a No clock game, or one turned off): the first vote, or the phase's own length. |
| Pause | `POST /api/admin/timer/pause?game_id=` | `paused` with `host_paused = true`, clearing votes, ready-ups and extension and pause requests, and keeping the time left. Players cannot ready up out of it. |
| Resume | `POST /api/admin/timer/resume?game_id=` | Lifts any pause (a host pause or a voted one). A long-term game gets back the time it had left; otherwise the clock restarts the way a phase starts: a new vote in a live Movement phase, the phase's own length otherwise. |
| Set time | `POST /api/admin/timer/deadline?game_id=` | Exactly one of `seconds_left`, `adjust_seconds` (running clock only) or `deadline` (Unix seconds, from the host's own clock). The clock runs to it whatever its stage, which ends a vote with no winner or lifts a pause. It must leave 10 seconds to 30 days (`NaN`/`Infinity` rejected with `422` via `allow_inf_nan=False`). |
| Turn off | `POST /api/admin/timer/stop?game_id=` | `timer = None`: the match is untimed until the host starts the clock again. |
| Lengths | `PUT /api/admin/timer/settings?game_id=` | Saves `TimerSettings`, the pace included (the **Clock Lengths** card switches between Live and Long-term). They apply from the next vote or phase, never to the clock already counting, and survive a rollback and a scenario reset. |

The clock still never holds a phase back: a host-set deadline resolves like any other, and everyone finalizing still resolves at once. A new phase starts its own clock as usual, so a host pause lasts for the phase it was set in.

---

## UI Presentation (`PhaseTimerWidget`)

`PhaseTimerWidget.tsx` renders at the top of `GameMap` with voting, extension, and ready-up controls (and collapses into a click-to-expand status pill such as `14:05`, `Vote · 0:42`, `Paused · 1/3 ready` or `Paused by host` in compact phone layouts). The vote buttons come from the open vote's `vote_minutes`, labelled in their two biggest units ("20 min", "1 h 30 min", "2 d 3 h"). A running clock more than a day out shows when it ends instead of ticking ("Ends Fri 21:30" over "2 d left", pill "Ends Fri 21:30"); in its last day it ticks as `h:mm:ss`. A host pause shows "Paused by the Host" with no ready-up. In a long-term game the running clock offers **+ 1 Day** and **Pause**, each with its count of requests, and a paused one says it picks up with the time it had left. The host enters every length as a whole number of minutes, hours or days. In Hypothetical Mode, the widget displays `hypotheticalMatchTimer` from the underlying live match so a player never misses a deadline while testing "what-if" moves.

---

## Invariants

- **Sandboxes and finished games have no clock**: `start_phase_clock()` sets `game.timer = None` when `game.winner` is set or no `timer_players` exist.
- **Only the host lifts a host pause**: `settle_timer()` never reopens a vote from a `host_paused` clock, and the ready route refuses it.
- **Lengths are settings, not turn state**: a rollback and a scenario reset keep the current `timer_settings` rather than the snapshot's.
- **The clock starts at Start (and restarts on refill from `waiting`)**: a match is created with its pace but no `timer`; the waiting room's Start calls `start_phase_clock` unless the pace is No clock. If a timed match drops below 2 players (`waiting`, `timer = None`) and later refills to 2+ players, `join_multiplayer_game` calls `start_phase_clock` to restart the clock when `timer_settings.mode != off` and the game is not over.
- **Authz runs before timer inspection**: `require_timer_player` (`backend/api/turns.py`) fails closed on `lacks_summary(game.game_id)` (`403`) and runs `verify_power_authorization` *before* checking `game.timer` existence, membership, or stage—preventing clock-state probing and unauthorized actions on unclaimed seats.
- **A paused long-term clock keeps its time**: every pause (players' or host's) stores `seconds_left`, and resuming gives it back. Setting a time clears it.
- **Seat changes settle the clock last**: `timer_players` reads both the seats and `surrendered_powers`, so join, leave and surrender call `refresh_timer` only after they have changed both. A player who takes over a surrendered power is a clock player from the moment they join (#767); refreshed any earlier, `timer.players` would leave them out for the rest of the phase and the clock routes would answer `403`.
- **Resilient expiry**: If auto-adjudication fails when a deadline expires, `tick_timer()` pauses the clock rather than looping on errors.

---

## Related Docs

- [Runtime & Infrastructure Model](../architecture/runtime-and-infrastructure.md)
- [Turn Notifications & Sound Effects](notifications-and-sound.md)
- [Admin & Creator Controls](admin-and-creator-controls.md)
- [Diplomacy 1901 Rulebook Reference](../guides/rulebook-reference.md)
