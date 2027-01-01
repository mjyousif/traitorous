# Press and Diplomacy

Press is the in-match chat of a multiplayer game: a public box everyone reads, private threads between powers, optional anonymity for the author, and *order suggestions* a player can attach to a message. The server is the only party that knows who really wrote what, so every message is filtered per reader before it leaves the backend. Press messages and per-seat read cursors live outside the board state, in their own normalized database tables, so chatting and playing never overwrite each other.

## Contents

- [Purpose and user-facing behavior](#purpose-and-user-facing-behavior)
- [Message kinds](#message-kinds)
- [Non-chat system events](#non-chat-system-events)
- [Who sees what](#who-sees-what)
- [Move suggestions](#move-suggestions)
- [Flow across the stack](#flow-across-the-stack)
- [Storage](#storage)
- [Unread tracking and the client store](#unread-tracking-and-the-client-store)
- [Invariants](#invariants)
- [Related docs](#related-docs)

## Purpose and user-facing behavior

Diplomacy is a negotiation game, so seated players need to talk without leaving the app. In a live match a player can:

- post to the **public box**, which every seated player (and any spectator) reads;
- open a **private thread** with one or more other powers by picking recipients (on the Diplomatic Standing rows, via the letter button);
- send either kind **signed** or **anonymous**;
- attach **suggested orders** to public press (signed or anonymous), a signed private message, or a one-to-one backchannel during any active phase (Movement, Retreats, or Adjustments);
- see an **unread** badge on the Press section, the collapsed rail and the phone's Press button;
- tap a territory named in a message to light it on the map. A reader who chose abbreviations sees every link as one (see [Territory Names](territory-names.md)); otherwise links read as typed.

The host may limit press when creating the match (the press rule, `GameRules.press`): *public only* closes private threads and backchannels, *quiet phases* closes everything during retreats and builds, and *no press* closes everything until the game is over, when the public box opens. The server refuses what the rule forbids (`403`); the Press section shows the rule in a one-line note, hides the composer while nothing may be sent, and drops the recipient buttons. See [New Game Page & Game Options](new-game.md#press-rules).

Before the host starts the match, the public box is the **waiting room chat**: seated players only, signed, public and without orders, whatever the press rule. Spectators read none of it until Start, when it becomes the game's public press (marked `waiting_room`, under a *Waiting room* divider), except in a no-press match, where Start deletes it. See [Waiting room chat](new-game.md#waiting-room-chat).

Only multiplayer matches have press. A hypothetical private copy (`sbx_*`) answers `404`; a solo or saved sandbox (or other non-match game) answers `409`. Only players holding a seat may send; a spectator or a host with no seat is refused with `403` (see [Spectating](spectating.md)). A power that has surrendered can no longer send.

## Message kinds

| Kind | Recipients | Readers before the game ends |
| :--- | :--- | :--- |
| Public, signed | none | every seated player and spectators |
| Public, anonymous | none | same readers; author hidden |
| Private thread, signed | 1 or more powers | sender and recipients |
| Private thread, anonymous | 1 or more powers | sender and recipients; author hidden |

An anonymous one-to-one message appears as a *backchannel* in the recipient's feed. Rules enforced on send:

- body is trimmed; an empty body is only allowed when orders are attached; maximum 1000 characters;
- the sender is dropped from the recipient list; sending only to yourself is refused;
- every recipient power must actually be held by someone;
- a sender may post at most 8 messages per 10 seconds per game (`429` beyond that).

## Non-chat system events

In addition to player chat, the public press feed records lifecycle, moderation, clock, and administrative events via `services/press_events.py` (`event_kind` and `event_data` stored in `press_messages.meta`, with nullable `sender_power` for seatless host/system actions):

- **Seat changes**: player joins (`seat_joined`), claims a country from Civil Disorder (`seat_claimed_from_cd`), releases a waiting-room seat (`seat_released`), or surrenders (`player_surrendered`).
- **Match lifecycle**: match started (`match_started`) and game over (`game_over` — solo victory or agreed draw).
- **Moderation & admin**: host kick (`player_kicked`), ban (`player_banned`), unban (`player_unbanned`), force-resolve turn, rollback, set-turn, board edits (`admin_action`), and clock pause/resume/extend (`clock_paused`, `clock_resumed`, `clock_extended`).
- **Copy & attribution**: Admin and moderation events use active voice (`Administrator ...`), and country events show the flag without duplicating country-icon chrome. Usernames for events are resolved at read time in `security/press.py` from `actor_id` via `storage.profiles` (`actor_id` and `guest_name` are stripped before leaving the backend).
- **No-press & waiting-room behavior**: System events still appear in the public box of `no press` matches; on Start, `delete_chat_press()` clears waiting-room chat messages while keeping `event_kind` rows with contiguous per-reader numbering. Waiting-room events stay hidden from spectators until Start.
- **Unified cards**: Draw proposals (`PressDrawCard`), suggested orders (`PressSuggestionCard`), and system events (`PressEventCard`) share a single `<PressCard>` / `<PressCardRow>` primitive (`PressCard.module.css`) with flush-right `messageTime` timestamps from `PressSection.module.css`. Clicking a board-edit admin card jumps to that `"Admin"` history snapshot (toggling back to live on second click), clicking a draw card toggles the draw panel, and clicking a suggestion card toggles the preview/draft sidebar (with no extra inline `Click to view` hint or chevron).
- **Silent notifications**: Events never play chat sound chimes (`classifyPressSound` returns `null` when `event_kind` is set).

## Who sees what

```mermaid
flowchart TD
    M[Stored message: real sender, recipients, anonymous flag] --> K{Viewer kind}
    K -- Seated player --> P{"Sender or recipient, or public?"}
    P -- no --> HIDE[Not sent at all]
    P -- yes --> A{"Anonymous and viewer is not the sender?"}
    A -- no --> SHOWN[Sender shown]
    A -- yes --> MASK["Sender = null; group thread lists whole thread as recipients"]
    K -- Spectator --> PUB["Public messages only, own numbering, anonymous authors hidden"]
```

Details that are easy to miss:

- **Hidden authors** are hidden from everyone but themselves, the host included.
- In an anonymous **group** thread the recipient list shown to others is the whole thread *including the author*, because the real list omits exactly the author and would give them away. In a **one-to-one** anonymous message the list stays just the recipient.
- **Numbering is per reader.** Each message carries a per-reader number (1, 2, 3 …) rather than the game-wide counter, whose gaps would reveal how much private press others exchange. Spectators have a separate public-only numbering.
- **Visibility never changes at game over.** Private threads stay private, anonymous authors stay hidden, and per-reader numbering stays unchanged after a winner is declared.
- A spectator never reads a private message, even after the game ends.
- **Before Start** a spectator reads nothing at all (`403`, and no socket push), and a waiting-room message names its author only while the same player still holds the seat (`seat_since` against the seat's `joined_at`).
- **Seat takeover.** A replacement player who claims an open or vacated seat inherits all of that country's earlier press (private threads and sent anonymous messages included, with `sender` shown for messages that country sent). Every press message carries `seat_since` (the author's `joined_at`, withheld from other readers and spectators on anonymous messages), so messages written under an earlier holder are labeled **former player** for all readers (never the replacement's name, and never "You"). A fresh seat claim resets the seat's read cursors so inherited press appears unread; re-entering one's own active or surrendered seat preserves `joined_at` and existing read marks.

## Move suggestions

Public press (signed or anonymous), a signed private message, or a one-to-one anonymous backchannel may carry `orders`, proposed orders for the current phase. The server validates and rebuilds them:

- Active phases only (`Movement`, `Retreats`, or `Adjustments`; `409` if the game is over or in another phase):
  - `Movement`: `HOLD`, `MOVE`, `SUPPORT`, `CONVOY` on existing units.
  - `Retreats`: `RETREAT` (with target) and `DISBAND` on dislodged units only.
  - `Adjustments`: `DISBAND` on existing units, and `BUILD` or `WAIVE` on active `BUILD_<POWER>_<HOME>` build slots (inland fleet builds are refused with `422`).
- At most one order per unit or build slot.
- **Public press** (signed or anonymous): units or build slots of **any power** on the board, so anonymous public posts can never point back at the author. Spectators also receive public suggestion `orders` and can preview them read-only on the map.
- **Signed private thread**: units or build slots of the sender and the recipients.
- **Anonymous backchannel** (1-to-1): units or build slots of the **recipient only**, so the suggestion cannot point back at the author. Anonymous group threads (2+ recipients) cannot carry `orders` (`422`).
- Provinces and coasts must exist (same level of checking as `POST /api/order`); legality is *not* checked.
- A suggestion is just data on the message. It never reads or writes the game's real orders.

On the client, `useSuggestionBoard` swaps a suggestion onto the map the same way a past turn is shown, leaving the player's own orders untouched. The view ends automatically when the turn resolves, the game ends, or the board is needed for something else (Hypothetical Mode, Direct-Edit, a past turn). Units or build slots that have since moved or disappeared are dropped. In the message list a suggestion is a compact card ("<Power> has sent you suggested orders.") with **View**, which loads it onto the map and into the right sidebar, and **Use orders** when it holds orders for the viewer's own units or build slots, which copies those into the player's real orders in one batch (nothing finalized).

A suggestion for a turn that has passed can still be looked at (#668): its **View** opens that turn in the turn selector, and the suggestion is drawn on that turn's board from the history in place of the orders actually given, read-only, with nothing to use. It closes when the selector leaves that turn, and it is never drawn on a turn stepped in Hypothetical Mode.

**Replies, updates, and declines.** A recipient can edit a suggestion and send it back as a counter-suggestion (`reply_to_id` pointing at the original, accepted only when every reader of the new message can read the original). Viewing a suggestion opens it in the right sidebar (`SuggestionDraftSidebar`): unmodified received suggestions show **Accept orders** and **Decline orders** at the bottom; editing an order switches the footer to a blue **Send counter-suggestion** (or **Send updated suggestion** when editing your own sent suggestion, graying out and disabling the superseded original card), with a top revert button to restore the original orders (and automatically restoring **Accept orders** / **Decline orders** if edits are reverted manually). Declining calls `POST /api/press/{message_id}/decline`, posting a non-clickable `suggestion_action: "decline"` card in the same thread and graying out/disabling the original card for both sender and receiver.

## Flow across the stack

```mermaid
sequenceDiagram
    participant UI as Press composer
    participant API as POST /api/press
    participant Mem as In-memory press
    participant WS as Game sockets
    participant DB as Supabase press tables
    UI->>API: power, recipients, anonymous, body, orders
    API->>API: check seat, rate limit, recipients, suggestion
    API->>Mem: number and add message (no await in between)
    API->>WS: broadcast_press
    WS-->>UI: each socket gets only what its seat may read, as it may see it
    API->>DB: persist_press (own write)
    API-->>UI: the sender's own view of the message
```

- **Read**: `GET /api/press` returns the caller's feed oldest first; `after` returns only newer messages by the caller's own numbering. A caller naming a seat they do not hold is refused. A seatless caller gets the public box with `power` null, and a private match then requires its passcode.
- **Moderation**: links and URLs in press bodies are rejected with `422`, except links to `traitoro.us` (and `/game/mp_*` links render inline with the target game's name). When `OPENAI_API_KEY` is configured, non-empty message bodies are also checked against the OpenAI Moderation API (`omni-moderation-latest`) before the message is stored or broadcast; messages flagged for hate are rejected with `422` and shown in the composer's alert banner without clearing the draft (upstream moderation errors fail open).
- **Live**: new messages arrive on the game socket as a `press` message. A seated socket receives it only if it may read it; a seatless socket only receives public ones. The socket learns its seat from the `auth` handshake, never from the URL.
- **Fallback**: while the socket is down the client polls the feed and catches up with `after` when it reconnects.

## Storage

Press is kept per game in memory, separate from `GameState`, and saved incrementally to normalized Supabase tables (`press_threads`, `press_thread_members`, `press_messages`, and `press_read_cursors`):

- A game save never touches the press tables and a press or read-cursor write never touches the board, so neither can overwrite the other with an older copy.
- Saves are coalesced per game: a save already running picks up messages or cursor advances added meanwhile.
- At most 2000 messages are kept in RAM; the oldest are dropped so memory cannot grow forever. `load_press_from_db()` paginates via `fetch_all_pages()` (1,000-row PostgREST pages ordered by `seq.asc`), and `next_press_seq()` uses `max(last_mem, _PERSISTED_PRESS_SEQ.get(game_id, 0)) + 1` so matches past 1,000 messages never truncate or collide on `unique (game_id, seq)`.
- Messages saved before per-reader numbering existed are numbered when loaded.
- If a load fails the API answers `503` rather than treating press or read cursors as empty.
- A message's `waiting_room` and `seat_since` ride in `press_messages.meta`. `delete_press` removes a match's messages, threads and read cursors (a no-press Start); a failed delete leaves memory as it was and Start answers `503`.

## Unread tracking and the client store

The client keeps press in a small store outside React (`frontend/src/lib/pressStore.ts`) so the socket, the Press section, the rail and the phone top bar share it without props. Unread is tracked per channel (`public`, `backchannel`, and each thread) as a monotonic `last_read` high-water mark (`seq`); reading never moves backwards.

- **Cross-device sync**: For seated players, `GET /api/press` returns server-persisted `last_read` cursors, `usePressSync` flushes local advances via `POST /api/press/read`, and other open tabs/devices for the same seat receive live `press_read` WebSocket updates. `localStorage` remains as an instant/offline cache and for spectators.
- Switching match or seat starts from empty (or that match/seat's saved marks). `PressSection` keys `<PlayerPressSection>` by `${gameId}:${power}` and `<SpectatorPress>` by `spectator:${gameId}` so pending messages reset across switches, and clears suggestion drafts only after `sendPress(...)` succeeds (leaving them intact on failure without clobbering a newer draft).
- **Drafts belong to their conversation.** The store holds one unsent message per channel, with the mask it was written under and the reason it was refused, if any. Opening another conversation shows that one's own draft, so private text is never left in the public box, and an anonymous draft comes back masked. A refused message returns to the conversation it was sent from, whichever is open by then. Drafts outlive the Press section (collapsing the sidebar, crossing the phone width) and end with the match or seat on screen; they are never saved to the browser.
- **Sounds**: `pressStore.subscribeIncoming` reports each message added after the feed's first read, once, for the match and seat on screen. `usePressSounds` picks the chime from the viewer's own copy: unsigned (`sender` null) or `anonymous` plays `anon`, a message with `recipients` plays `dm`, anything else `public`. The player's own messages never chime, and a spectator only ever hears the public box they are sent. See [Notifications & Sound](notifications-and-sound.md).

## Invariants

- The server never sends a stored message (real sender) to a client; every outgoing copy comes from the view functions in `security/press.py`.
- Anonymity holds against the host and against list-length and numbering leaks.
- A client-supplied `power` only chooses among seats the caller holds.
- Press and board persistence stay independent writes.
- Suggestions never mutate real orders.
- The match's press rule is enforced on the server (`_refuse_by_press_rule` in `api/press.py`); the client only mirrors it.
- A press sound is decided only from the viewer's copy, so an anonymous message always plays the `anon` chime and the sound never hints at its author.
- A fresh seat claim resets that seat's press read cursors, and messages from an earlier holder (`seat_since` different from the current holder's `joined_at`) are never attributed to the replacement player.

## Related docs

- [Spectating](spectating.md)
- [New Game Page & Game Options](new-game.md)
- [Territory Names](territory-names.md)
- [Sandbox and Hypothetical Mode](sandbox-and-hypothetical-mode.md)
- [Admin and creator controls](admin-and-creator-controls.md)
- [Turn clock](turn-clock.md)
- [API reference](../backend/api-reference.md)
- [Database](../architecture/database.md)
- [Service interactions](../architecture/service-interactions.md)
