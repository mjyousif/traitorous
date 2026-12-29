# Secrecy and Authorization

Traitorous is a simultaneous-move game, so the most important server guarantee is that a live match never leaks one power's orders (or anything derived from them) to another player. This document explains how that guarantee is built: how the server decides which seat a caller holds, the single sanitizer every outgoing game state passes through, how the WebSocket learns who is connecting, how press hides authors and private threads, and how each mutation is authorized per seat.

## Contents

- [The invariant](#the-invariant)
- [Who is the caller?](#who-is-the-caller)
- [The sanitizer: one exit for every game state](#the-sanitizer-one-exit-for-every-game-state)
- [Masking does not depend on status](#masking-does-not-depend-on-status)
- [A game with no summary fails closed](#a-game-with-no-summary-fails-closed)
- [WebSocket handshake and broadcast](#websocket-handshake-and-broadcast)
- [Per-seat mutation authorization](#per-seat-mutation-authorization)
- [Sandboxes and hypothetical work](#sandboxes-and-hypothetical-work)
- [Press visibility and anonymity](#press-visibility-and-anonymity)
- [Public summaries and PII](#public-summaries-and-pii)
- [Related docs](#related-docs)

## The invariant

> A caller sees hidden orders only for a seat they hold. The server finds that seat from their token; a `power` a client names is only a hint that picks among seats the caller really holds.

Everything below follows from it. Secrecy is enforced on the **server's outgoing side**: the authoritative `GameState` holds every power's orders, and nothing leaves the backend without being rebuilt for one specific viewer. The frontend is never trusted to hide anything. (The database's own RLS is a second, separate layer; see [Database](database.md).)

## Who is the caller?

Three small functions in `backend/security/secrecy.py` answer the question, all working from the match's participant list (`MultiplayerGameSummary.participants`, one entry per seat):

| Function | Question it answers |
| :--- | :--- |
| `caller_holds_seat` | Does this caller sit in power X's seat? Matches strictly on `user_id` (never email). With no token, only a *guest* seat (one whose id is not a Supabase UUID) counts as held. |
| `viewer_power_for` | Which power's hidden orders may this caller see? Honors the requested power only if the caller holds it; otherwise falls back to the first seat the signed-in caller holds; otherwise nobody (`None`). |
| `require_own_seat` | Raise 401 for unauthenticated callers on hosted or account-owned seats, and 403 unless the caller holds that seat (live matches only). |

A `None` viewer power means "spectator or stranger": they see no one's orders. Shared route guards in `backend/security/deps.py` (`require_game_viewer`, `require_seat_access`, `require_host_access`) compose game loading, authorization, post-`await` / in-lock `reverify()`, and `sanitize_state()` so routes fail closed uniformly; `backend/tests/unit/test_auth_guardrails.py` classifies every `/api/*` and `/ws/*` route and checks these structural invariants. Identity itself (the token, guests, demo sign-in) is covered in [Identity and Auth](identity-and-auth.md).

## The sanitizer: one exit for every game state

`sanitize_game_state_for_viewer(game, viewer_power)` is the only way a live match's `GameState` reaches a client. For a live match it rebuilds, per viewer:

- **`orders`**: the viewer's own real orders, plus the *default* orders (the rulebook's "unordered units hold") for every other power. Foreign players look as though they have submitted nothing.
- **`issues`**: only validation issues belonging to the viewer's power.
- **`preview`**: re-adjudicated from the masked orders, so the stored preview (which reflects everyone's real orders) never leaves the server.
- **`unit_options`**: recomputed from the masked orders, so a foreign fleet's secret convoy never makes a destination "turn green".
- **`admin_log`**: `actor` is resolved centrally from `actor_id` / `PROFILE_NAMES` (defaulting to `"Envoy"` and scrubbing any legacy email actors without exposing local-parts; `actor_id` is cleared on outgoing copies), and `acknowledged_by` keeps only the viewer's own `user_id` and the nameless tokens (a seat, `guest`), scrubbing any legacy email tokens. The viewer comes from `bind_viewer` (set by `saved_sandbox_guard` for every HTTP route) or, for a game socket, from the identity its `auth` message gave (`ConnectionManager.socket_viewers`); where it is unknown the viewer has no id, so the entry shows only seats.

Every HTTP response and WebSocket message that carries a live game goes through it.

```mermaid
flowchart LR
    Store[("GAMES: authoritative state, all orders")]
    San{{"sanitize_game_state_for_viewer"}}
    Store --> San
    San -->|"HTTP responses: orders, seats, turns, games, sandbox"| HTTP["Per-caller JSON"]
    San -->|"socket connect and refresh"| WS1["Socket client"]
    San -->|"manager broadcast, one state per socket"| WS2["Every other socket"]
    Tok["Bearer token / auth message"] --> Who["viewer_power_for"]
    Who --> San
```

For broadcasts, the connection manager keeps the seat each socket resolved at connect time and builds one masked state per *viewing power* within a broadcast (not one per socket: masking runs the adjudicator), so a single order submission produces a different payload for each seat and spectators share one. Sends run concurrently with a timeout, so one stalled client cannot delay the others; a socket that is slow or fails unexpectedly is dropped and logged.

## Masking does not depend on status

Masking applies whenever the game is a **multiplayer match** and has no winner. It deliberately ignores `status`:

- A lobby nobody has joined yet is `waiting`, yet the first player's orders are already theirs alone.
- A match that dropped back to one player is also `waiting` and still masks.
- Once a winner exists, the match is over, nothing is hidden any more, and only email stripping on the admin log still applies.
- Solo sandboxes and the default demo game are not multiplayer matches, so they are returned as-is.

```mermaid
stateDiagram-v2
    [*] --> Masked: multiplayer match, no winner
    Masked --> Masked: waiting / active / paused
    Masked --> Open: winner declared
    Open --> [*]
```

## A game with no summary fails closed

Seats, owner and passcode live in a game's `MultiplayerGameSummary`. A member's private `sbx_` sandbox copy has none by design. Any other game held in memory without one (`lacks_summary`) is a game with nothing on record about who may enter or administer it, so every check treats it as a **live match nobody may touch**, never as an open one: `is_multiplayer_match` is true (orders stay masked), `verify_admin_access`, `verify_power_authorization`, `require_view_access` and `require_own_seat` all refuse, and no one holds a seat. The same goes for a saved game whose stored summary cannot be read: it is not loaded at all (see [Lobby Sync & Eviction](consistency-and-persistence.md#lobby-sync--eviction)).

## WebSocket handshake and broadcast

Browsers cannot set an `Authorization` header on a WebSocket, and a token or passcode in the URL would land in request logs (Cloud Run records full URLs). So the game socket (`/ws/games/{game_id}`) identifies the caller with a first message instead:

```mermaid
sequenceDiagram
    participant C as Client
    participant S as Game socket
    participant G as Guards
    participant M as Connection manager
    C->>S: connect ?handshake=1&power=X
    S->>C: accept
    C->>S: {type: auth, token, passcode}
    Note over S: no message within 10 s, or a bad token, means signed out
    S->>G: viewer_power_for(token user, power X)
    G-->>S: seat or None
    alt private sandbox or saved sandbox owned by someone else
        S-->>C: close 4403
    else passcode-protected match and caller holds no seat
        S->>G: check_passcode
        G-->>S: ok, wrong (4403) or rate limited (4429)
    end
    S->>M: register socket with its seat
    S->>C: game_update (sanitized for that seat)
    loop While connected
        alt Client sends {type: refresh}
            S->>M: socket_has_access?
            alt kicked, host-banned (private), or deleted
                S-->>C: close 4403
            else allowed
                Note over S: REFRESH_COOLDOWN_SECONDS = 1.0 per socket
                S-->>C: game_update (sanitized)
            end
        else Broadcast (game, press, press_read)
            M->>M: re-check socket_has_access
            alt revoked
                M-->>C: close 4403
            else allowed
                M-->>C: payload sanitized per socket
            end
        end
    end
```

Close codes `4004` (no such game), `4403` (not allowed) and `4429` (too many wrong passcodes) are ones the client must not reconnect after. A socket opened without `?handshake=1` is simply a stranger's. The game socket rejects `lacks_summary` games immediately with `4403`, re-checks private sandbox seat ownership, saved sandbox ownership, deleted-game status, and `lacks_summary` in `ConnectionManager.socket_has_access`, re-verifies access after `tick_timer` awaits on both connect and `refresh`, and is closed with `4403` when its game/lobby is deleted (`close_game_sockets`). The lobby socket (`/ws/lobby`) never carries game state, only email-stripped public summaries.

## Per-seat mutation authorization

Reading is only half of it. Every mutation is checked against the caller's own seat:

| Check | Used by | Rule |
| :--- | :--- | :--- |
| `verify_power_authorization` | order submission, batch updates, clear-all, finalize, unfinalize | In a live match the caller must hold that power's seat (by `user_id`); the creator has no override. On a hosted server any unauthenticated call rejects with `401` before inspecting seat occupancy or unit ownership, and auth/passcode checks run before turn, winner, pregame, inactive-power, or draw-pool guards. A wrong user gets `403`. The response is masked for the caller's own seat (`viewer_power_for`), never the power the request named. |
| `require_seat_access` | draws, timer votes, extension requests, pause, ready-up | Loads the game, enforces seat ownership (`401` hosted anon, `403` wrong seat), and supports in-lock `reverify()` + `sanitize_state()`. |
| `require_host_access` | admin turn controls, rollback, board edits, force-resolve, scenarios, timer start/overrides, waiting room, moderation | Only the match creator (matched strictly by `creator_id`), from the verified token alone (with `allow_guest_host=True` where local guest hosts exist). Unknown game is `404`, no token is `401`, non-creator is `403`, and `lacks_summary` is `403` for everyone. |
| `require_own_seat` | reads and actions that would reveal a seat's orders | 401 for unauthenticated callers on hosted or account-owned seats; 403 unless the caller holds the seat. |
| `require_view_access` | viewing a private match, its summary, history and press, and copying it into a saved sandbox | Seated participants and the match's host (`seated_or_host`, so a host still without a seat in the waiting room can open their own game) pass; anyone else needs the passcode (see [Identity and Auth](identity-and-auth.md#private-match-passcodes)). Active `host_ban` accounts are refused with `403` (or WebSocket `4403` on initial connect, refresh, and broadcast) even with the passcode, while voluntary surrenderers keep access. `GET /api/games/{id}` answers a refused non-banned caller with `redact_private_summary` (no name, players or board; just `has_passcode`), so a link can still ask for the passcode. |
| `resolve_seat_user` | create, join, leave, surrender, save-sandbox | The seat's user id is the token's; without one, only a non-account id and only in local mode (`runtime_mode`). |

Who is acting is always the verified token. The server reads no `X-User-Id` or `X-User-Email` header and no `user_id` / `email` in an admin request body, so a client cannot claim to be the host, put another name in the admin log, or dismiss another player's admin warning. `POST /api/admin/acknowledge` records the token's `user_id` and the seats that token holds; a caller with no token is a guest and can only speak for a seat claimed without an account (`caller_holds_seat` with no user).

The creator cannot act for another seat: an order written for one would come back with that seat's hidden orders. The host's ways of changing the board are the logged admin actions (Edit Board, rollback, force-resolve; explicit foreign-order overrides submitted via Edit Board always emit an `[ADMIN OVERRIDE] Updated order` log entry even when matching the unit's existing order so Edit Board cannot act as an order-guessing oracle), and mutations across admin, orders, turns, draws, seats, waiting room, moderation, delete, and sandbox endpoints serialize under `adjudication_lock` via `locked()` / `reverify()` (failing closed with `404` if a game is deleted mid-`await`) and `viewer_power_for` response sanitization (with `execute_adjudication` always called outside the non-reentrant lock).

`POST /api/power` moves the shared `active_power`; on a live match only a seated player may call it (`401`/`403` before validating `power` against the map topology). `release-seat` and `hide` verify seat membership (`403`) before lifecycle (`409`) checks.

## Sandboxes and hypothetical work

Hypothetical orders never run on a shared match: `reject_on_multiplayer_match` answers 409 and directs the player to a private sandbox. A private sandbox copied from a match is built from `sanitize_game_state_for_viewer(source, viewer_power)`, so it contains only what that seat could already see, and it is registered against the seat it came from. A saved or private sandbox is owner-only: `saved_sandbox_guard` (`security/sandbox_access.py`, re-exported from `security/secrecy.py`) is a router-level dependency that inspects every route's `game_id` (path or query), so a new endpoint cannot forget the check. `caller_owns_saved_sandbox` fails closed for any non-UUID `creator_id` (`None`, empty, `DELETED_ACCOUNT_ID`, or guest) on a hosted server; in local mode only an explicit non-deleted guest id stays open. History and exit of a private sandbox are exempt so it can always be closed, and `POST /api/sandbox/exit` re-verifies seat/view access after closing before returning match orders.

There is no board shared by every visitor. Every route that acts on a game requires its `game_id` (a request without one answers `422`), so nothing falls back to a board one visitor could change for all the others. The lobby's New Sandbox (`POST /api/games/new-sandbox`) builds a fresh standard board on the server for a signed-in caller and files it as a `saved_` sandbox they own. On a hosted server, `POST /api/games/save-sandbox` resolves identity before loading the source game (re-verifying access after profile preload), and live-match calls to sandbox endpoints (`clear-foreign`, `exit`, `rewind`, `reset`) reject unauthenticated callers with `401` before answering `409`. Custom draft maps (`security/map_access.py`) are restricted to their author across `new-sandbox`, `solo-sandbox`, `playtest` (using `require_map_read_access` so draft and missing maps both answer `404`), and `POST /api/scenario`; `POST /api/games` accepts only published (`is_public=True`) maps so matches cannot lock an unpublished draft. Studio endpoints scrub raw `author_id` UUIDs for non-owners and rate-limit unauthenticated calls to `POST /api/studio/maps/validate` per IP (`429`).

## Press visibility and anonymity

Press (chat) has its own rules in `backend/security/press.py`, applied when messages are read and when they are pushed to sockets:

- **Public** messages (no recipients) are readable by every seated player. **Private** messages are readable by the sender and the recipients only.
- **Anonymous** messages keep the same readers, but the author is hidden from everyone except themself, the host included. In a group thread the recipients list is widened to the whole thread so the missing name is not deducible; a one-to-one anonymous message keeps just its recipient.
- **Per-viewer numbering**: each player is sent `seq` numbers 1, 2, 3... of the messages *they* can read, so gaps never reveal how much private press others exchange.
- **Unchanged at game over**: press visibility, anonymity, and per-viewer numbering never change when the game ends.
- **Spectators** (no seat) read only the public box, numbered by its own public counter. Anonymous public authors stay hidden, private messages are never readable (even after game over) and spectators cannot send.
- **Waiting room**: before Start (`pregame`), press is the seated players' chat. `GET /api/press` runs `require_view_access` before parsing `power` or disclosing waiting-room status, and re-verifies view access and seat ownership after loading press/cursors; a caller without a seat reads nothing (`403`), the socket sends waiting-room messages only to seated sockets (`broadcast_press`), and only signed public messages without orders may be sent, so nothing written there can hide or target a seat before the game. Unauthenticated press writes on a hosted server, missing power, or account-owned seat return `401`, and both `POST /api/press` and `POST /api/press/read` re-verify seat ownership and rules after async awaits (including `moderate_message`). A message names its author's seat and that seat's `joined_at` (`seat_since`), never an account id; a client shows *former player* once the seat has changed hands. In a no-press match Start deletes the chat, and refuses to start (`503`) if it cannot.
- **Private read cursors**: per-channel `last_read` marks (`POST /api/press/read`, `GET /api/press`, and `press_read` WebSocket pushes) belong strictly to each seat—never exposed to rival powers or spectators, and never broadcast to sockets of another seat.

## Public summaries and PII

Lobby summaries go to everyone, so `sanitize_summary_for_viewer` returns a copy with participant `display_name` (`resolve_participant_name`) and `created_by` (`resolve_host_name`) resolved strictly from `PROFILE_NAMES` by UUID (defaulting to `"Envoy"` / `"Unknown host"`, never an email or email local-part), and the board preview dropped unless the caller is asking for their own games (`/api/games/mine`). Account ids are removed too: a participant's `user_id` and the `creator_id` come back as `""` unless they are the viewer's own (`viewer_ids`, defaulting to the request's `bind_viewer`), because an account id is what a caller would claim in order to act as someone. The lobby list and socket pass `viewer_ids=()`, and a game broadcast gives each signed-in socket its own copy. Ids that are not account ids (a local guest seat, `guest`) are kept. Details of how identity data is stored live in [Identity and Auth](identity-and-auth.md#pii-stripping).

**Turn emails** leave the server too, so they follow the same rule: an email names only what every player in the match can see (the match name, the turn, the reader's own power, the deadline, the winner), never orders, press or another player's name, and a private match's passcode never appears in its link. The unsubscribe link is the one place a secret travels in a URL, because an email link cannot carry a header: its token is a random uuid that can only turn turn emails off, it names no account, and it is a path parameter so the app's own telemetry records only the route template (Cloud Run's request log still holds the full URL). See [Turn Emails](../features/notifications-and-sound.md#turn-emails).

**Random draw**: nobody chooses a country in a drawn game. `join` ignores a requested `power` and picks the pool place, Start deals the countries with `secrets.SystemRandom` on the server, and only the host can call Start. A pool's places are ordinary seats, sanitized like any other (account ids scrubbed). See [Random draw](../features/new-game.md#random-draw).

The waiting room and participant moderation add `host_power`, `bans`, and `viewer_banned`. `host_power` names the seat the creator holds, so every viewer can see who the host is without the creator's id being sent. `bans` (one record per `(game, user)` for surrenders and host bans) is always scrubbed to `[]` by `sanitize_summary_for_viewer`, and `viewer_banned` is computed only for the viewer's own ids. Active `host_ban` records deny private-match viewing on HTTP (`GET /api/game`, `GET /api/games/{id}`, `POST /api/games/{id}/unlock`), `GET /api/search` (which also masks open-seat status in `action` on redacted passcoded hits), profile shared/history listings (`profile_service.py` via `user_has_active_host_ban`), and WebSockets (initial connect, refresh, and broadcast) even when the banned account presents the passcode or had previously surrendered; voluntary surrenderers keep private-match access without a passcode. Whether the caller is the host is decided on the server by `is_creator` on the start and moderation routes, never from `host_power`. See [the waiting room](../features/new-game.md#waiting-room).

## Related docs

- [Identity and Auth](identity-and-auth.md)
- [Service Interactions](service-interactions.md)
- [Database Setup and Row-Level Security](database.md)
- [System Overview](system-overview.md)
