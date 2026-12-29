# New Game Page, Waiting Room & Game Options

Hosting a match happens on its own page at `/new` (issue #292). A new match then waits in its **waiting room** until the host presses Start. The page puts the choices every host makes first (the game's name, who can join, the pace) and the variants after them, with the starting board and a summary of the game beside the form. The variants are **game options**: rules the host picks once, when the game is created, which then hold for the whole match. The options system is built so that a new option is a field, a check and a control, with no migration.

## Contents

- [Purpose and user-facing behavior](#purpose-and-user-facing-behavior)
- [Ways in](#ways-in)
- [Flow across the stack](#flow-across-the-stack)
- [Waiting room](#waiting-room)
- [Pace](#pace)
- [Waiting room chat](#waiting-room-chat)
- [Game options](#game-options)
- [Countries in play](#countries-in-play)
- [Random draw](#random-draw)
- [Starting forces](#starting-forces)
- [Press rules](#press-rules)
- [End year](#end-year)
- [Remembered settings and drafts](#remembered-settings-and-drafts)
- [Adding an option](#adding-an-option)
- [Invariants](#invariants)
- [Related docs](#related-docs)

## Purpose and user-facing behavior

- **Basics**: the game's name (a suggested name for a signed-in host, with a button for another), the map (only when Map Studio is on and there is more than one map), and **Who can join**: *Public* (listed in the lobby) or *Private* (a passcode, shared with the game's link).
- **Pace** (#436): *Long-term* (the default: Orders, Retreats and Builds each run 1 to 7 days, default 3 / 1 / 1), *Live* (exactly three vote lengths from 10 to 60 minutes, and Retreats and Builds of 5 to 30 minutes) or *No clock*. The clock starts at Start. See [Pace](#pace).
- **Players and countries**: **Countries in play** (a flag toggle per country, all on by default; a country switched off sits the match out, see [Countries in play](#countries-in-play)), and **Start**, when the host's Start button unlocks: *Any time with 2+ players* or *Once every seat is filled*. The page has no country picker: the host claims a country in the waiting room like everyone else (see [The host's seat](#the-hosts-seat)).
- **Variants** (a lighter card): one control per game option, drawn from the options registry. Leaving them alone gives a classic game.
- **Little explanation on the page.** A field is its label and its choices; what a choice means is in its tooltip (and a rule chip's), not in a line under it.
- **The preview** (right column on a wide screen, sticky): the map's starting board, **At a glance** (map, who can join, the pace, *Your country: Picked in the waiting room* or *Drawn at Start*, and a chip per rule that differs from classic), and **Create game**. A problem that stops the game being created (a private game with no passcode) shows under the button, which stays disabled.
- **Phone**: one column. The preview leads the page and Create sits in a bar at its foot, always in reach.
- **Guests** can fill in the whole page. Create reads *Sign in to create* and opens the sign-in modal on *Create Account*; the page keeps everything they set.
- **After Create**: the host lands in the game's [waiting room](#waiting-room) with no seat yet, public or private, with its link (and a private game's passcode) to copy.

## Ways in

| From | What opens |
| :--- | :--- |
| The lobby's **Host game** button | `/new` |
| A profile's *Invite to game* → **Host New Campaign** | `/new` |
| Map Studio's **Host Match with This Map** | `/new`, with that map picked |
| The address bar, a bookmark, Back/Forward | `/new` (`ViewMode` `'newGame'`, `utils/gameRoute.ts`) |

Leaving a board with staged Edit Board changes asks first, as every other way off the board does.

## Flow across the stack

```mermaid
sequenceDiagram
    participant P as /new (NewGamePage)
    participant D as useNewGameDraft
    participant S as useSeatActions
    participant API as POST /api/games
    participant G as services/game_setup
    P->>D: edits (name, privacy, pace, rules)
    D->>D: sanitize, check (draftProblem, rulesProblem)
    D->>D: store draft in sessionStorage (no passcode)
    P->>S: Create (signed in)
    S->>API: name, map_id, is_private, passcode, clock, rules
    API->>G: topology_for_new_game, check_new_game
    G-->>API: 404/400/422, or OK
    API->>G: new_game_state (board + rules)
    API-->>S: summary (with rules)
    S-->>D: remember settings in localStorage
    S-->>P: open the waiting room (status pregame, host unseated)
```

`check_new_game` refuses a request the map cannot hold (`422`): a country not on the map, a private game without a passcode, or countries left out that the map does not have, that repeat, or that leave fewer than two to play. The page sends no `creator_power`. The field is still accepted outside a draw, seating the host there at once (the E2E helpers and backend tests use it), in which case a country left out may not be the host's own; in a draw it is ignored. The name is at most 80 characters and the passcode 64. `new_game_state` builds the starting board and copies the rules onto `GameState.rules`; the summary carries a copy too, so lobby rows can show the rules without the board.

## Waiting room

Every new match is created with status `pregame`. `/game/<id>` on a `pregame` match draws `WaitingRoomView` (`components/waitingRoom/`) in place of the board, laid out like `/new`: the seats and the invite card on the left, the starting board, At a glance, Start and the chat on the right (on a phone, one column with Start in a bar at the foot).

- **Seats.** Anyone who may view the game claims an open country (only the countries in play have seats), moves to another one (*Switch*) or leaves. The seats update live through the game socket. Leaving from the lobby's game menu does the same, at once: a game that has not started has nothing to surrender, so it shows no Surrender & Leave dialog.
- **Invite.** The game's link to copy, and a private game's passcode for a player whose client knows it (the host who set it, or a player who typed it).
- **Start.** Only the host has the button. It unlocks by the game's `start_unlock` rule: two seated players, or every country in play seated. While it is locked the reason shows under it. Everyone else sees *Waiting for <host> to start the game.* Nothing starts a game by itself.
- **Kick / Ban / Unban.** The host can **Kick** a player (freeing their seat so they can still rejoin) or **Ban** them (freeing their seat and barring them from rejoining until **Unban** is clicked in the Banned Players section).
- **Chat.** The seated players talk before the game starts; see [Waiting room chat](#waiting-room-chat).
- **The host leaving.** When the host leaves their seat, the host role passes on to the longest-seated player, an account before a guest seat, and a game nobody is left in is deleted. Another player leaving never moves the role, and never deletes a game whose host has no seat (see below).

```mermaid
stateDiagram-v2
    [*] --> pregame: POST /api/games
    pregame --> pregame: join / release-seat / kick / ban / unban
    pregame --> active: POST /api/games/{id}/start (host, start rule met)
    active --> completed: winner or agreed draw
```

**On the server** (`api/waiting_room.py`, `api/participants.py`, rules in `services/waiting_room.py` & `services/seat_vacancy.py`):

| Route | Who | Refuses |
| :--- | :--- | :--- |
| `POST /api/games/{id}/start` | the host | `403` not the host, `409` not in the waiting room or the start rule not met (the reason is the detail) |
| `POST /api/games/{id}/kick` | the host | `403` not the host, `409` finished match or sandbox, `404` an empty seat, `400` the host's own seat |
| `POST /api/games/{id}/ban` | the host | `403` not the host, `409` finished match or sandbox, `404` an empty seat, `400` the host's own seat |
| `POST /api/games/{id}/unban` | the host | `403` not the host, `409` sandbox, `404` no active ban for `target_user_id` |

Start sets `active`, starts the clock at the game's pace (none for *No clock*) and publishes the game and the lobby; the board opens for everyone through the socket. While a match is `pregame`, `reject_if_not_started` (`services/order_guards.py`) answers `409` to orders, finalizing, resolving, the clock, admin turn controls and board edits, Hypothetical Mode and scenario loads. Press is open to the seated players as the [waiting room chat](#waiting-room-chat). Surrender is refused too (`409`): releasing the seat is the way out.

### The host's seat

The host starts with no seat. The game is still theirs: it is in their own games (`GET /api/games/mine`), they see the waiting room, Start and Remove, and they claim a country (or sign up to a draw's pool) from the seat list like any player.

- **Who is the host.** The server keeps `creator_id` only in the host's own copy of the summary, so the client tells the host from `creator_id === user.id` (`hostsGame` in `utils/waitingRoom.ts`), never from `host_power`, which is only the host's seat and is `null` while they have none.
- **Their own private game.** `seated_or_host` (`security/secrecy.py`) lets the host in without the passcode: viewing, the game socket and claiming a seat.
- **Leaving.** A seatless host has nothing to leave. A player leaving the room empty keeps the game for its host; only the host leaving their own seat passes the role on or deletes an empty game.
- **Start.** A host with no seat may still start a game once the start rule is met; they then watch it.
- **The lobby.** Their cards read *Hosting · pick your country in the waiting room* (or *sign up to the pool*), with no flag and no Leave menu, and open the waiting room.

**Bans** are stored once per `(game, user)` in `MultiplayerGameSummary.bans` (the `public.game_bans` table). They never leave the server: `sanitize_summary_for_viewer` sends `[]` and computes `viewer_banned` only for the banned viewer. Instead the summary carries `host_power`, the host's seat, so a client can show the Host tag and Start without the host's account id.

**In the lobby** a `pregame` game is listed like any other open game. Browse rows and the strip read *Not started*; the featured game reads *Ready to start* for a host whose Start is unlocked, and its button reads *Open waiting room*.

## Pace

The pace is not a `GameRules` field: it is the match's `TimerSettings` (`GameState.timer_settings`), which the host can still change in Turn and Clock Settings, so it travels in its own `CreateGameRequest.clock`. The page holds it as a `PaceDraft` (`utils/gamePace.ts`), which keeps the Live and the Long-term picks apart so switching between them loses neither; `paceSettings` turns it into the request's `TimerSettings`, `describePace` into the At a glance line. The server accepts only the lengths the page offers (`check_new_game`, `422` otherwise), and a request without `clock` gets *No clock*. The waiting room shows the pace once the game's board has loaded. How each pace runs is in [Turn Clock](turn-clock.md#pace-live-long-term-or-no-clock).

## Waiting room chat

The waiting room's chat (`WaitingRoomChat`, under Start) is the match's public press box, opened early for the seated players. It uses the same routes, socket push and `pressStore` as the board's Press section.

- **Who.** Only seated players read and send it. A caller without a seat (a visitor, the host without a seat, a removed player) gets `403` from `GET /api/press`, and the socket pushes it to seated sockets only (`broadcast_press` skips spectator sockets for a `waiting_room` message, as it does for a private one). The host has no extra tools.
- **What.** Signed public messages only: recipients answer `403`, `anonymous` answers `403`, and attached orders answer `409` (`_refuse_in_waiting_room` in `api/press.py`). The host's press rule does not apply yet, so players can talk even in a match with no press.
- **Marked.** Each message sent before Start carries `waiting_room: true` and `seat_since`, the sender's `GameParticipant.joined_at`. Seats change hands in the waiting room, so a reader names the author from the seat only when its holder still has that `joined_at` (`pressAuthor` in `utils/pressHelpers.ts`); otherwise the message reads *former player*. No account id is stored or sent.
- **At Start.** Under `full` and `public` the messages stay: they become the game's public press, which spectators can read from then on, shown under a *Waiting room* divider. Under `none` Start deletes the match's press first (`storage.press.delete_press`: messages, threads and read marks); if the delete fails Start answers `503` and the game stays in the waiting room, so nothing said there outlives a no-press start.

## Game options

`GameRules` (`backend/domain/game_rules.py`, mirrored in `frontend/src/types/newGame.ts`) holds every option. Each field's default is how games played before the option existed, so a saved game or a stored row without the field loads as the game it always was.

| Option | Field | Values | Default |
| :--- | :--- | :--- | :--- |
| Countries | `assignment` | `choose`, `random` | `choose` (each player picks a country) |
| Countries in play | `inactive_powers` | the map's countries left out | `[]` (every country plays) |
| Starting forces | `starting_forces` | `standard`, `choose` | `standard` (the map's usual units) |
| Start | `start_unlock` | `two_players`, `full` | `two_players` |
| Press | `press` | `full`, `quiet`, `public`, `none` | `full` |
| End year | `end_year` | `null`, or a year from the map's first to 30 years on | `null` (play until someone wins) |

**Where the rules live.** `GameState.rules` holds them for the whole game. They are saved in the game's JSON and in the `multiplayer_games.rules` column (a JSON object, `{}` for a game from before the column), which the lobby reads. A rollback and a scenario reset keep the current rules, since they are match settings, not turn state.

**The registry.** On the client, `frontend/src/gameOptions/registry.ts` holds one `GameOptionDef` per `GameRules` key. Its type (`GameOptionRegistry`) makes a missing entry a compile error. Each entry gives:

- `section`: the card it sits in, `players` (Players and countries) or `variants` (Variants),
- `label`, `defaultValue`, and `isValue` (the guard that cleans a value read back from storage),
- `Control`: the input, given the value, the whole rules and the map (`GameOptionContext`). Each choice carries its explanation as a tooltip; the page draws no help text under an option,
- `summarize`: a chip for At a glance and lobby rows, `null` when the value is the default,
- `validate` (optional): a reason the draft cannot be created yet,
- `isAvailable` (optional): whether the option applies to the chosen map,
- `isMoot` (optional): whether another rule makes this one moot, so the page hides its control (a draw hides the Start choice).

`RulesSummary` draws the chips, or *Classic rules* when there are none.

## Countries in play

A host may leave countries out (`GameRules.inactive_powers`, #551). This is not an empty seat. A country nobody has claimed yet keeps its units in Civil Disorder. A country left out has none:

- `new_game_state` (`services/game_setup.leave_out_inactive_powers`) removes its units and orders and drops its centers from `ownership`, so its home centers start as neutral stars anyone may take. A scenario reset does the same again, since the rules outlive the board.
- It tints nothing. The home-land fallback that colors unclaimed non-center land for its home power skips a country left out, on the server (`displayed_owners(..., inactive_powers=...)` for the homepage board) and on the client (`utils/displayedOwner.ts`, fed `MatchRulesContext.inactive`, for the live map, past turns, ownership changes and the province inspectors). Its land draws neutral until a playing country claims it (#750).
- Its seat cannot be taken: `join` answers `409`. The lobby (`storage/lobby.open_powers`, `to_row`) and search count only countries in play, as open or claimed seats and in `max_players`.
- Nothing waits on it. Readiness waits only on claimed seats whose power has units, orders or adjustments, and a country left out has none of these. Press refuses a recipient nobody holds.
- Victory still needs the map's usual number of centers.

On the client, every list of a match's countries goes through one helper: `usePowersInPlay()` (`hooks/usePowersInPlay.ts`, fed by `MatchRulesContext` (`hooks/useMatchRules.ts`), which `App` provides from the open game's rules), or the pure `powersInPlay` in `utils/powersInPlay.ts`. The standings, press recipients, spectator bar, phone power switcher, Hypothetical Mode, turn history filters and the War Ledger all use it. The new game page's preview drops the countries left out (`startingBoard(nodes, inactive)`), At a glance shows a chip ("5 countries"), and the waiting room offers no seat for it.

## Random draw

A host may have the countries drawn at random (`GameRules.assignment` `random`, #318). On the page, *Countries: Random draw* hides the Start choice, since a draw always waits for a full pool: the request carries `start_unlock` `full`, and `check_new_game` enforces it (and drops any `creator_power`) whatever a client sends. The host signs up to the pool in the waiting room like everyone else.

```mermaid
sequenceDiagram
    participant P as Player
    participant S as Server
    participant H as Host
    P->>S: POST /join (no country)
    S->>S: pool_place: the first free seat
    S-->>P: summary (a place in the pool)
    H->>S: POST /start (pool full)
    S->>S: draw_countries: SystemRandom shuffle
    S-->>P: game_update: the drawn seat
    P->>P: board opens on it, "You drew France"
```

- **A sign-up is a seat.** Before Start a player in the pool holds a seat the server picks (`services/waiting_room.pool_place`): the one they hold, else the first free country in play. A named `power` is ignored, so nobody picks a country and nobody moves around the pool. Holding a seat keeps leaving, the host's Remove, the host passing on, the chat and the lobby's counts working as in any waiting room. The client never shows that seat as a country: `PoolList` lists the players in sign-up order with the open places, and the board preview marks no piece as theirs.
- **Start.** `start_problem` asks for a full pool (*The draw needs a full pool (n of N signed up).*). Start then deals the countries in play out among the pool with `secrets.SystemRandom().shuffle` (`draw_countries`), before the status turns `active`. Each player keeps their `joined_at`. On the client `useWaitingRoom` moves the player to their drawn seat (`lockedPower`) and shows *You drew France.* as the board opens.
- **The chat.** A waiting-room message names its sender's seat and `seat_since`. In a drawn game the seat was only a place in the pool, so the client names the author by whoever still has that `joined_at`, whatever seat they hold now, by player alone with no country (`pressAuthor(..., drawnSeats)`). Saved press is never rewritten.
- **The lobby.** A browse row of a pool (`LobbyGameRow.draw_pending`) shows *n of N signed up* and a Sign up button that joins at once. The country filter skips it, since none of its seats is a country yet. The player's own cards say *Signed up* instead of a country.
- **After Start** a game is like any other: a seat left later is claimed by country.

## Starting forces

A host may let the players pick their own starting units (`GameRules.starting_forces` `choose`, #293; *Starting forces: Players pick* in Variants). The match then opens on a **Setup** turn before the map's first Spring.

```mermaid
flowchart LR
    S[Start] --> W["Setup<br/>(Winter 1900 Adjustments,<br/>empty board)"]
    W -->|each player: Army, Fleet or Waive<br/>per home center, in secret| R[resolve]
    R -->|undecided slot: the usual unit<br/>explicit Waive: empty| SP[Spring 1901 Movement]
```

- **The board.** `new_game_state` (`services/game_setup.begin_with_setup`, after leaving countries out) empties the board and sets the turn to Winter of the year before the map's start, Adjustments (`engine/setup_turn.setup_turn_of`). The home centers stay owned, so the `diplomacy` engine owes each country one build per home center, as in any winter. A scenario reset goes back to Setup.
- **Picking.** The order panel shows the usual build slots under *Starting units*: Army, Fleet or Waive for each home center. The phase box reads *SETUP* and the top bar's pill *Setup / before 1901*. A fleet is refused (`422`) in a center with no coast, on a coast the center lacks, or on a split-coast center with no coast named (`validate_build_slot`), a check that holds for every build.
- **Undecided centers.** A slot nobody decided (the default, a non-explicit WAIVE) resolves as the map's usual unit there (`fill_unpicked_setup_slots`, called by `adjudicate_turn` on a Setup turn). Only an explicit Waive leaves a center empty, and that country starts a unit short. Finalizing confirms every order, so `/api/finalize` first fills the finalizing player's undecided slots with their usual units. A country nobody plays gets its usual units.
- **Secrecy.** Picks are build orders, so `sanitize_game_state_for_viewer` masks every other country's slots to the default WAIVE until the turn resolves, when all picks are revealed together.
- **Readiness and the clock.** Every seated country owes builds, so the turn waits for every seated player to finalize. The clock runs it at the Builds length (`adjustment_minutes`).
- **Combines with** countries left out (they owe no builds) and a random draw (the draw happens at Start, before Setup).
- **The map must allow it.** `check_new_game` answers `422` for a map whose usual starting units do not all stand in their own country's home centers (`can_choose_starting_forces`), since one build per home center could not give its start back.
- **Statistics.** The Setup turn is not a played turn: `played_history` (`engine/game_record.py`) drops it from the War Ledger and the game's record, and a game with custom starts records no openings. The in-game Openings button is hidden for it (`useMatchRules().customStart`). The new game page and waiting room previews show an empty board.

## Press rules

| Rule | During the game | Once the game is over |
| :--- | :--- | :--- |
| `full` | Public box and private threads | Unchanged |
| `quiet` | As `full` in Movement; nothing in Retreats and Adjustments (a Setup turn included) | As `full` |
| `public` | Public box only, signed or anonymous | Unchanged |
| `none` | Nothing | The public box opens |

The server holds the rule (`api/press.py`, `_refuse_by_press_rule`): a message to any recipient under `public` or `none` is refused with `403`, and so is any message under `none` until the game is over. Private threads stay closed after the game under both rules. A move suggestion rides on a message, so the same rule applies to it.

The client mirrors it (`pressRuleNote` in `components/tools/PressSection.tsx`). The Press section shows a one-line note, hides the composer under `none` until the game ends, and hides the recipient bar. The standings' letter buttons, which pick a private recipient, appear only under `full` and `quiet`.

Under `quiet` the phase is checked again after the last `await`, so a message still being checked when the turn resolves is refused. The composer stays in place but disabled, keeps the draft, and says when press reopens (`pressReopens` in `utils/quietPhases.ts`). Draw proposals and answers still post their notices, since they are not messages a player writes.

## End year

A host may give the game a last year (`GameRules.end_year`; *End year* in Variants). The rules are in `engine/end_year.py`, applied by `services/turn_service._resolve_phase`.

```mermaid
flowchart LR
    F["Fall of the end year resolves"] --> W{"Outright win?"}
    W -->|yes| O["winner"]
    W -->|no| R{"Retreats due?"}
    R -->|yes| P["Play the retreats"] --> C
    R -->|no| C["Count the centers"]
    C -->|one leader| V["winner + end_year_reached"]
    C -->|tie| T["draw_powers + end_year_reached"]
```

- **No winter.** The game stops on the turn just played, so nobody builds or disbands that year.
- **Who can win.** The countries somebody is still playing: seated and not surrendered, as with an agreed draw. A country with no player keeps its centers but is passed over, and the Game Over modal says so when it held as many as the victors. If nobody is left playing, the board alone decides.
- **It counts as a win.** The result is an ordinary `winner` or `draw_powers`, so profiles, statistics and the lobby treat it like any other. `GameState.end_year_reached` only changes the words, so a tie is never called an agreed draw.
- **Where it shows.** At a glance on `/new` and in the waiting room, the player's own game cards and the public games list (`LobbyGameRow.end_year`), and above the standings during the game.
- **The map must reach it.** `check_new_game` answers `422` for a year before the map's first or more than 30 years after it. The page drops an end year that does not fit when the map changes.

## Remembered settings and drafts

| Storage | Key | Holds | Written | Cleared |
| :--- | :--- | :--- | :--- | :--- |
| `localStorage` | `traitorous_last_game_settings` | map, who can join, pace, rules | after a game is created | *Reset to defaults* |
| `sessionStorage` | `traitorous_new_game_draft` | the draft in progress, without the passcode | on every edit | after a game is created |

The next visit to `/new` starts from the last settings, with a new suggested name. The draft lets a guest's settings survive a sign-in that reloads the page (OAuth returns to `/`). Neither ever holds a passcode, and the last settings never hold a name. Both are read back through a sanitizer (`utils/newGameDraft.ts`), because a player can edit them: an unknown map or rule value (and a country saved by an older page, which is dropped), or a length the Pace card does not offer, falls back to the default.

## Adding an option

1. **The rule.** Add a field to `GameRules` in `backend/domain/game_rules.py` with a default that is how games play today, and the same field to `GameRules` in `frontend/src/types/newGame.ts`.
2. **The check and the board.** If a choice can be wrong for a map, refuse it in `check_new_game`. If it changes the starting board, build that in `new_game_state`.
3. **The enforcement.** Enforce the rule where its action is taken (a route, the adjudicator), on the server. The client may mirror it for a better page, never instead.
4. **The control.** Add `frontend/src/gameOptions/options/<name>.tsx` with its `GameOptionDef` and register it in `registry.ts`. The compiler fails until it is there.
5. **Tests and docs.** A unit test for the default and the old-save load, an integration test for the enforcement, the registry tests, and a row in this doc's options table.

No migration is needed: the `rules` column stores the whole object.

## Invariants

- **Invariant**: In a draw the countries are dealt only by the server, at Start, with `secrets.SystemRandom`. A request never picks a place in the pool, and no client shows a pool's seat as a country before the draw.
- **Invariant**: In a Setup turn an undecided build slot becomes the map's usual unit when the turn resolves, and finalizing fills a player's undecided slots the same way before confirming them. Only an explicit Waive leaves a home center empty.
- **A country left out has no seat, units or centers, and is listed nowhere.** The server refuses its seat and leaves it out of every seat count. The client draws a match's countries only through `usePowersInPlay` / `powersInPlay`, never the map's full power list.

- **Invariant**: Every `GameRules` default is how games played before that option existed, so a game saved before an option loads unchanged.
- **Invariant**: Rules are fixed when the game is created. Nothing edits them afterwards; a rollback or a scenario reset carries them over unchanged.
- **Invariant**: The server enforces every rule. The page and the in-game UI mirror it, but a request that breaks a rule is refused whatever the client shows.
- **Invariant**: A `pregame` match takes no turn action, and only its host's Start moves it on. The status is named `pregame`, not `lobby`, because older migrations, re-applied on every deploy, rewrite a legacy `lobby` value to `waiting`.
- **Invariant**: The removal counts (`lobby_removals`) hold account ids and never leave the server.
- **Invariant**: Before Start, press is the waiting room chat: seated players only, signed, public and without orders, and spectators are sent none of it. A no-press match starts only once that chat is deleted.
- **Invariant**: The client tells the host from `creator_id` (`hostsGame`), never from `host_power`, since a host may hold no seat. Only the host leaving their own seat passes the role on or deletes an empty waiting room.
- **Invariant**: Neither remembered settings nor the stored draft ever holds a passcode, and both are sanitized when read back.

## Related docs

- [Press & Diplomacy](press-and-diplomacy.md)
- [Lobby Browse, Filtering & My Games](lobby-browse-and-filtering.md)
- [API Reference](../backend/api-reference.md)
- [Data Models](../architecture/data-models.md)
- [State Management](../frontend/state-management.md)
