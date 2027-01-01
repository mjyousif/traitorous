# Backend REST API Reference

The backend exposes a JSON REST API under the `/api` prefix on port `8000`. All requests and responses use standard `application/json` formatting. CORS allows credentials from a fixed list of local origins (`http://localhost:5173`, `http://127.0.0.1:5173`, `http://localhost:8000`, `http://127.0.0.1:8000`), and when hosted (`runtime_mode.is_hosted()`, i.e. on Cloud Run or under `ENVIRONMENT=production`) only from `FRONTEND_ORIGIN`.

### Multi-Game Room Scoping (`?game_id=...`)
Every operational endpoint names its game, in the path (`/api/games/{game_id}/...`) or with a required query parameter `?game_id=<id>`. There is no default game: a request that leaves `game_id` out answers `422`. Sandboxes and multiplayer matches pass their own `game_id` with every request.

### Request pipeline

Middleware added last runs first (Starlette), so a request passes through them in this order. Every HTTP router except `internal` carries `saved_sandbox_guard` as a dependency, which refuses anyone but the owner on a route naming a saved or private sandbox. Identity comes only from the verified `Authorization: Bearer` token; a private match's passcode only from the `X-Passcode` header.

```mermaid
flowchart LR
    Req([HTTP request]) --> Tel["TelemetryMiddleware<br/>api_request log: route template, status, latency"]
    Tel --> Sec["SecurityHeadersMiddleware<br/>nosniff · X-Frame-Options DENY · Referrer- and Permissions-Policy (pure ASGI)"]
    Sec --> Host["CanonicalHostMiddleware<br/>hosted www.apex -> PUBLIC_APP_URL (301/308, pure ASGI)"]
    Host --> Gz["GZipMiddleware<br/>≥ 1000 bytes"]
    Gz --> Cors["CORSMiddleware<br/>local origins, or FRONTEND_ORIGIN when hosted"]
    Cors --> Route{router}
    Route -->|"/api/* (all others)"| Guard["saved_sandbox_guard<br/>401 / 403 on someone else's sandbox"]
    Guard --> Deps["route dependencies<br/>get_current_user (JWT) · require_view_access · passcode limit"]
    Deps --> H["handler (api/*.py)"]
    Route -->|"/api/internal/*"| Int["internal.py<br/>Bearer INTERNAL_TICK_SECRET only"]
    Route -->|"/ws/*"| WS["websocket.py<br/>auth first message"]
```

## Contents

- [Endpoint Summary](#endpoint-summary)
- [Detailed Specifications: Runtime Feature Flags](#detailed-specifications-runtime-feature-flags)
- [Detailed Specifications: Map Pack Resources](#detailed-specifications-map-pack-resources)
- [Detailed Specifications: Lobby & Multiplayer Management](#detailed-specifications-lobby--multiplayer-management)
- [Detailed Specifications: Search & User Profiles](#detailed-specifications-search--user-profiles)
- [Detailed Specifications: Statistics](#detailed-specifications-statistics)
- [Detailed Specifications: Match & Tactical Operations](#detailed-specifications-match--tactical-operations)
- [Detailed Specifications: Administrator Controls](#detailed-specifications-administrator-controls)
- [Detailed Specifications: Press](#detailed-specifications-press)
- [Detailed Specifications: Real-Time WebSocket Synchronization](#detailed-specifications-real-time-websocket-synchronization)
- [Detailed Specifications: Client Telemetry](#detailed-specifications-client-telemetry)

---

## Endpoint Summary

### Runtime Feature Flags
| Method | Endpoint | Description | Request Body | Response Model |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/features` | Return active runtime feature flags (`Cache-Control: no-store`; `ENABLE_MAP_STUDIO` and `ENABLE_AERO_THEME`, both default `false`, and the registered DMCA agent) | *None* | `FeatureFlags` |

### Client Telemetry
| Method | Endpoint | Description | Request Body | Response Model |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/client-errors` | Accept a bounded, redacted browser error report and emit `client_error` structured telemetry (`202` accepted, `413` > 8 KiB, `429` rate-limited per IP) | `ClientErrorReport` | `{ status }` |

### Map Pack Resources
| Method | Endpoint | Description | Request Body | Response Model |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/maps` | List available public 4-layer Map Pack manifests with resolved layer URLs | *None* | `List[MapManifest]` |
| `GET` | `/api/maps/{map_id}` | Fetch one Map Pack's `manifest.json` with resolved layer & art URLs (drafts require author auth) | *None* | `MapManifest` |
| `GET` | `/api/maps/{map_id}/nodes` | Fetch Layer 1 (`nodes.json`): powers, provinces, adjacencies, starting units | *None* | `NodeLayer` |
| `GET` | `/api/maps/{map_id}/geometry` | Fetch Layer 2 (`geometry.json`): SVG province borders and impassable shapes | *None* | `GeometryLayer` |
| `GET` | `/api/maps/{map_id}/style` | Fetch Layer 4 (`style.json`): placements, typography, theme, power styles, coast tags | *None* | `StyleLayer` |
| `GET` | `/api/maps/{map_id}/openings` | Fetch optional map-specific opening lines (`{"openings": []}` when absent) | *None* | `OpeningsLayer` |
| `GET` | `/api/maps/{map_id}/art/{asset_path}` | Fetch Layer 3 art/flag asset (`.svg`, `.png`, `.webp`) with `Cache-Control` (drafts require author auth; `404` for non-owners) | *None* | Binary/SVG asset |

### Map Creator Studio (`/api/studio/maps/*`)
> Requires `ENABLE_MAP_STUDIO=true` (returns `404 Not Found` when disabled).

| Method | Endpoint | Description | Request Body | Response Model |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/studio/maps` | List the signed-in caller's custom drafts/published maps (`myMaps`) and cloneable public `templates` | *None* | `StudioMapListResponse` |
| `GET` | `/api/studio/maps/{map_id}` | Fetch full 4-layer bundle + ownership metadata (`rulesLocked` populated only for the owner; private drafts require author auth) | *None* | `StudioMapDetailResponse` |
| `POST` | `/api/studio/maps` | Create a new private custom Map Pack draft (`401` if guest, `409` on ID collision) | `StudioMapBundle` | `StudioMapDetailResponse` |
| `PUT` | `/api/studio/maps/{map_id}` | Update an existing custom Map Pack (`403` on bundled or non-owner maps; `409` `RULES_LOCKED` on rule/node edits once multiplayer matches exist; `422` if invalid while published; `503` if usage check unavailable) | `StudioMapBundle` | `StudioMapDetailResponse` |
| `POST` | `/api/studio/maps/validate` | Run full structural, adjacency, geometry, style, and DATC compilation validation (`401` if guest) | `StudioMapBundle` | `MapValidationReport` |
| `POST` | `/api/studio/maps/{map_id}/publish` | Validate and publish a custom Map Pack to public Lobby listings (owner only; `422` if invalid) | *None* | `StudioPublishResponse` |
| `POST` | `/api/studio/maps/{map_id}/unpublish` | Revert a published custom Map Pack to private draft (owner only) | *None* | `StudioPublishResponse` |
| `DELETE` | `/api/studio/maps/{map_id}` | Delete a custom Map Pack (`403` on bundled or non-owner maps; `409` `MAP_IN_USE` while multiplayer matches reference it; `503` if usage check unavailable) | *None* | `{ status, id }` |
| `POST` | `/api/studio/maps/{map_id}/playtest` | Validate and launch a fresh Solo Sandbox session on the custom Map Pack | *None* | `GameBootstrapResponse` |

### Lobby & Match Management
| Method | Endpoint | Description | Request Body | Response Model |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/games` | List public matches (never private campaigns, sandboxes or drafts) | *None* | `List[MultiplayerGameSummary]` |
| `GET` | `/api/games/browse` | Page through public matches with seat, country and turn filters; no emails or user ids | Query: `seats`, `countries`, `turn_op`, `season`, `year`, `page`, `page_size` | `LobbyBrowsePage` |
| `GET` | `/api/games/mine` | The signed-in caller's own games, private campaigns and saved sandboxes included (`401` without a token) | *None* | `List[MultiplayerGameSummary]` |
| `GET` | `/api/games/{game_id}` | Fetch summary metadata, participants, and status for a game room | *None* | `MultiplayerGameSummary` |
| `POST` | `/api/games/{game_id}/unlock` | Verify a private match's `X-Passcode` header (no host/seat bypass) and return its summary (`403` wrong/missing passcode or host ban, `429` rate limited) | *None* | `MultiplayerGameSummary` |
| `POST` | `/api/games` | Create a new multiplayer room (public or private with passcode) | `CreateGameRequest` | `MultiplayerGameSummary` |
| `DELETE` | `/api/games/{game_id}` | Delete a match lobby and remove its state from Supabase | *None* | `Dict[str, str]` |
| `POST` | `/api/games/{game_id}/join` | Claim a sovereign Great Power seat (validating passcode if private) | `JoinGameRequest` | `GameBootstrapResponse` |
| `POST` | `/api/games/{game_id}/release-seat` | Free the caller's claimed seat in a waiting room before Start (`409` on a started match or sandbox) | `ReleaseSeatRequest` | `GameBootstrapResponse` |
| `POST` | `/api/games/{game_id}/hide` | Hide a finished match from the caller's "My games" without vacating the seat | `HideGameRequest` | `GameBootstrapResponse` |
| `POST` | `/api/games/{game_id}/surrender` | Concede sovereign command into Civil Disorder, free the seat, and record the surrender ban (`409` in waiting room) | `SurrenderRequest` | `GameBootstrapResponse` |
| `GET` | `/api/games/{game_id}/bans` | Host only: list active bans (host bans and surrenders) in the match | *None* | `GameBansResponse` |
| `POST` | `/api/games/{game_id}/kick` | Host only: free another player's seat without banning them (waiting room or mid-match Civil Disorder) | `KickParticipantRequest` | `GameBootstrapResponse` |
| `POST` | `/api/games/{game_id}/ban` | Host only: ban a player from the match (freeing any seat into Civil Disorder and blocking future joins until unbanned) | `BanParticipantRequest` | `GameBootstrapResponse` |
| `POST` | `/api/games/{game_id}/unban` | Host only: lift an active ban (host ban or surrender) so the player may claim a free seat again | `UnbanParticipantRequest` | `GameBootstrapResponse` |
| `POST` | `/api/games/{game_id}/start` | Host only: start a match out of its waiting room once its start rule is met | `StartGameRequest` | `GameBootstrapResponse` |
| `POST` | `/api/games/{game_id}/draw/propose` | Propose a draw shared by the caller's seat and the powers named (their centers must exceed half) | `DrawProposeRequest` | `GameState` |
| `POST` | `/api/games/{game_id}/draw/accept` | Accept the draw on the table for the caller's seat; the last acceptance ends the game | `DrawResponseRequest` | `GameState` |
| `POST` | `/api/games/{game_id}/draw/decline` | Decline (or, as the proposer, withdraw) the draw on the table | `DrawResponseRequest` | `GameState` |
| `POST` | `/api/games/{game_id}/acknowledge-game-over` | Stamp `game_over_seen_at` for the calling seated participant | *None* | `{ ok, game_over_seen_at, summary }` |
| `POST` | `/api/games/solo-sandbox` | Mint or resume an isolated draft sandbox (`solo_<8-hex>`), or export `?source_game_id=` into a fresh draft (backs Studio playtest; the lobby no longer calls it) | JWT (hosted) / *None* (local) | `GameBootstrapResponse` |
| `POST` | `/api/account/magic-link` | Send a Supabase magic sign-in link by email or username without revealing the email or whether the account exists (unauthenticated; `400` on disallowed `redirect_to` origin, `429` past rate limit or email cooldown) | `MagicLinkRequest` | `MagicLinkResponse` |
| `POST` | `/api/account/login` | Sign in with email or username and password (unauthenticated; `401` on invalid credentials, `429` past per-pair or per-IP failure limit) | `LoginRequest` | `LoginResponse` |
| `POST` | `/api/account/password-reset` | Send a Supabase password recovery link by email or username without revealing the email or whether the account exists (unauthenticated; `400` on disallowed `redirect_to` origin, `429` past the per-address rate limit or inside Supabase's per-email cooldown) | `PasswordResetRequest` | `PasswordResetResponse` |
| `PATCH` | `/api/account/profile` | Update the signed-in caller's public username across `profiles` and all active games (`401` without a token, `409` if the username is taken) | `UpdateProfileRequest` | `UpdateProfileResponse` |
| `GET` | `/api/account/name` | Read the signed-in caller's private full name (`401` without a token) | *None* | `UpdateFullNameResponse` |
| `PUT` | `/api/account/name` | Update or clear the signed-in caller's private full name (`401` without a token, `422` > 80 chars, `503` DB failure) | `UpdateFullNameRequest` | `UpdateFullNameResponse` |
| `DELETE` | `/api/account` | Delete the signed-in caller's account: live seats fall into civil disorder, finished seats stay under a deleted-account id, owned sandboxes are deleted (`401` without a token or for a deleted account, `503` when the account's games cannot be read, `502` when Supabase Auth refuses; nothing changes on an error) | — | `DeleteAccountResponse` |
| `PUT` | `/api/account/portrait` | Set or clear the signed-in caller's WWI leader profile portrait (`401` without a token, `422` on invalid `portrait_id`) | `UpdatePortraitRequest` | `UpdatePortraitResponse` |
| `GET` | `/api/notifications/settings` | The signed-in caller's turn-email setting and whether this server sends turn emails (`401` without an account, `503` when Supabase does not answer) | *None* | `NotificationSettingsResponse` |
| `PUT` | `/api/notifications/settings` | Turn the caller's turn emails on or off; who is changed comes only from the token | `UpdateNotificationSettingsRequest` | `NotificationSettingsResponse` |
| `GET` | `/api/notifications` | The caller's own notification-bell notices, newest first, 50 a page (`offset`), with the unread count and the matches it is about (`401` for a guest or signed-out caller, `503` when Supabase does not answer). Who is read comes only from the token | Query: `offset` | `NotificationFeedResponse` |
| `GET` | `/api/notifications/unread` | The caller's unread count (at most 99) and `unread_game_ids` | *None* | `NotificationCountResponse` |
| `POST` | `/api/notifications/read` | Mark the caller's own notices read: exactly one of `ids`, `game_id` or `all` (`422` otherwise); notices of other accounts are never touched | `MarkNotificationsReadRequest` | `NotificationCountResponse` |
| `GET` | `/api/notifications/unsubscribe/{token}` | No sign-in. An HTML page with a confirm button (opening the link changes nothing; `404` for a malformed token) | *None* | HTML |
| `POST` | `/api/notifications/unsubscribe/{token}` | No sign-in. Turns off turn emails for the account holding `token` (RFC 8058 one-click target; `404` for an unknown token, `503` when Supabase does not answer) | *None* | HTML |
| `GET` | `/api/search` | Unified global search (`q`, `type`, `limit`) across Games, Users, and extensible Maps with private-game filtering | Query: `q`, `type`, `limit` | `GlobalSearchResponse` |
| `GET` | `/api/users/me/profile` | Signed-in caller's lightweight profile header (`401` without a token) | *None* | `UserProfileResponse` |
| `GET` | `/api/users/{username}/profile` | Public or viewer-aware user profile header (`404` if missing) | *None* | `UserProfileResponse` |
| `GET` | `/api/users/me/games` | Signed-in caller's paginated historical games (`401` without a token; `shared_games` omitted) | Query: `page`, `page_size` | `UserGamesResponse` |
| `GET` | `/api/users/{username}/games` | Public or viewer-aware shared games (`!is_self`) and paginated historical games (`404` if missing) | Query: `page`, `page_size` | `UserGamesResponse` |
| `GET` | `/api/users/me/stats` | Signed-in caller's career statistics (`401` without a token) | *None* | `CareerStats` |
| `GET` | `/api/users/{username}/stats` | User's career statistics (`404` if missing) | *None* | `CareerStats` |

### Match & Tactical Operations
| Method | Endpoint | Description | Request Body | Response Model |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/game` | Fetch current game state (scoped to caller's seat) and province topology | *None* | `GameBootstrapResponse` |
| `POST` | `/api/power` | Switch active viewing power (returns what the caller's own seat may see) | `SetPowerRequest` | `GameState` |
| `POST` | `/api/order` | Submit or update an order for a single military unit or build slot | `SingleOrderUpdateRequest` | `GameState` |
| `POST` | `/api/orders/batch` | Update multiple orders simultaneously (atomic: an invalid batch changes nothing) | `OrderSubmissionRequest` | `GameState` |
| `POST` | `/api/orders/clear-all` | Reset every order of a given power to the phase default and withdraw its finalization | `SetPowerRequest` | `GameState` |
| `POST` | `/api/finalize` | Pre-flight sanity check and finalize power's orders; auto-adjudicates when all are ready | `FinalizeRequest` | `FinalizeResponse` |
| `POST` | `/api/unfinalize` | Unlock finalized orders for subsequent editing | `SetPowerRequest` | `GameState` |
| `POST` | `/api/simulate` | Execute non-destructive tactical preview resolution using official DATC rules (requires view access / `X-Passcode` on private matches; `409` when game is over) | *None* | `SimulationResult` |
| `POST` | `/api/adjudicate` | Commit orders, resolve combat, advance season/phase (`?turn=` guards against a double resolve) | *None* | `GameState` |
| `POST` | `/api/scenario` | Reset board and load predefined tactical scenario (host only on live match) | `ScenarioRequest` | `GameState` |

### Statistics
| Method | Endpoint | Description | Request Body | Response Model |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/stats/global` | Public numbers across every finished multiplayer match on a map (`map_id`, default `europe_1901`): country results, common moves, hot spots, alliances, and openings once 300 games are logged. No auth; names no game or player | *None* | `GlobalStatsResponse` |

### Turn History
| Method | Endpoint | Description | Request Body | Response Model |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/history` | List all resolved phases of the game, oldest first | *None* | `List[TurnHistoryEntry]` |
| `GET` | `/api/history/stats` | Per-power tactical, diplomatic, and logistics War Ledger derived strictly from resolved history (a won match's is read from its stored stats record) | *None* | `CampaignStatsResponse` |
| `GET` | `/api/press` | The press (chat) the caller's seat may read, oldest first, plus that seat's per-channel `last_read` cursors (a spectator: the public box alone with `{}`); `?after=<seq>` for newer messages only | *None* | `PressFeed` |
| `POST` | `/api/press` | Send press from the caller's seat to the public box or a private thread, signed or anonymous | `PressPostRequest` | `PressMessageView` |
| `POST` | `/api/press/read` | Advance the caller's own per-channel read cursor monotonically and push `press_read` to the same seat's other sockets | `PressReadRequest` | `PressReadResponse` |
| `POST` | `/api/press/{message_id}/decline` | Record a decline response card inside the same thread as a suggested-orders message | *None* | `PressMessageView` |
| `GET` | `/api/history/{index}` | One resolved phase as it began, with every power's orders and how each resolved | *None* | `TurnRecord` |

### Sandbox
| Method | Endpoint | Description | Request Body | Response Model |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/sandbox/enter` | Enter/resume Hypothetical Mode: ephemeral `sbx_` branch for multiplayer, or solo checkpoint | `SetPowerRequest` | `GameState` |
| `POST` | `/api/sandbox/exit` | Exit Hypothetical Mode and return real board & orders unchanged without mutating live match | `SetPowerRequest` | `GameState` |
| `POST` | `/api/sandbox/clear-foreign` | Reset all foreign hypothetical orders to default HOLD (`409` on live match) | `SetPowerRequest` | `GameState` |
| `POST` | `/api/sandbox/rewind` | Rewind a multiplayer `sbx_*` branch (`require_own_seat`) or a solo/saved sandbox (`require_saved_sandbox_owner`) to an earlier turn and truncate later turns (`409` on live match) | `SandboxRewindRequest` | `GameState` |
| `POST` | `/api/sandbox/reset` | Reset a multiplayer `sbx_*` branch to the live match's current turn (`require_own_seat`, masks foreign live orders; `409` on live match or saved sandbox) | *None* | `GameState` |
| `POST` | `/api/games/save-sandbox` | Promote draft sandbox in-place or save clone of solo match session | `SaveSandboxRequest` | `MultiplayerGameSummary` |
| `POST` | `/api/games/new-sandbox` | Save a fresh Spring 1901 board as a sandbox owned by the caller (the lobby's New Sandbox; signed in only) | `NewSandboxRequest` | `MultiplayerGameSummary` |

### Phase Clock & Timers
| Method | Endpoint | Description | Request Body | Response Model |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/games/{game_id}/timer/start` | Start the match clock in a match that has none: a live vote, or the phase's own length (host only) | *None* | `GameState` |
| `POST` | `/api/games/{game_id}/timer/vote` | Vote on length of Movement phase (one of the vote's `vote_minutes`, or pause) | `TimerVoteRequest` | `GameState` |
| `POST` | `/api/games/{game_id}/timer/extend` | Request more time (+5 min live, +1 day long-term), or withdraw the request | `TimerToggleRequest` | `GameState` |
| `POST` | `/api/games/{game_id}/timer/pause` | Long-term only: ask to pause the running clock (time left kept), or withdraw; `409` in a live game | `TimerToggleRequest` | `GameState` |
| `POST` | `/api/games/{game_id}/timer/ready` | Ready up in a paused game: a long-term clock picks up with its time left, a live one opens a new vote | `TimerToggleRequest` | `GameState` |
| `POST` | `/api/admin/timer/pause?game_id=` | Host: pause the clock until the host resumes it | *None* | `GameState` |
| `POST` | `/api/admin/timer/resume?game_id=` | Host: lift a pause: a long-term game gets back its time left, a live one opens a new vote (or the phase's own clock) | *None* | `GameState` |
| `POST` | `/api/admin/timer/deadline?game_id=` | Host: set the time left, nudge the deadline, or set an end time | `TimerDeadlineRequest` | `GameState` |
| `POST` | `/api/admin/timer/stop?game_id=` | Host: turn the clock off (match becomes untimed) | *None* | `GameState` |
| `PUT` | `/api/admin/timer/settings?game_id=` | Host: set the match's clock lengths | `TimerSettings` | `GameState` |
| `POST` | `/api/internal/tick-deadlines` | Internal (`INTERNAL_TICK_SECRET` Bearer): adjudicate/settle overdue offline matches (`503` unconfigured, `401` invalid token, counts only) | *None* | `TickDeadlinesResponse` |

### Administrator & Game Creator Controls
| Method | Endpoint | Description | Request Body | Response Model |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/admin/status` | Query creator permissions and rollback snapshot depth | *None* | `AdminStatusResponse` |
| `POST` | `/api/admin/rollback` | Revert game state to pre-adjudication timeline snapshot | `AdminRollbackRequest` | `GameState` |
| `POST` | `/api/admin/set-turn` | Arbitrarily jump season, year, or phase | `AdminSetTurnRequest` | `GameState` |
| `POST` | `/api/admin/board-edit` | Atomically commit staged Direct-Edit board changes with concurrency check | `AdminBatchBoardEditRequest` | `GameState` |
| `POST` | `/api/admin/acknowledge` | Acknowledge admin action log entries for the calling viewer | `AdminAcknowledgeRequest` | `GameState` |

### Developer & Testing Utilities
| Method | Endpoint | Description | Request Body | Response Model |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/test/seed` | Seed game state for LLM-driven E2E tests and local dev verification (`403` in prod) | `SeedScenarioRequest` | `GameState` |

### Real-Time WebSocket Synchronization
| Protocol | Endpoint | Description | Client Messages | Server Broadcasts |
| :--- | :--- | :--- | :--- | :--- |
| `WS` | `/ws/games/{game_id}` | Live room state sync (orders, finalization, adjudication, participants), new press, same-seat `press_read` cursor sync, and `notifications_changed` (no content) to sockets signed in as an account whose notices changed, in any match | `{"type": "ping"}` / `{"type": "refresh"}` | `WebSocketGameUpdate`, `WebSocketPressUpdate`, `WebSocketPressReadUpdate`, `{"type": "notifications_changed"}` |
| `WS` | `/ws/lobby` | Live multiplayer game browser sync | `{"type": "ping"}` / `{"type": "refresh"}` | `WebSocketLobbyUpdate` |

---

## Detailed Specifications: Runtime Feature Flags

The `/api/features` router ([`backend/api/features.py`](../../backend/api/features.py)) exposes public runtime feature flags evaluated per request by [`backend/features.py`](../../backend/features.py).

### `GET /api/features`
- **Auth**: None required (safe public boolean flags; registered inside `saved_sandbox_guard` in `backend/main.py`).
- **Headers**: Always sets `Cache-Control: no-store` so Cloud Run environment changes take effect immediately on browser reload.
- **Response (`FeatureFlags`)**:
  ```json
  {
    "map_studio": false,
    "aero_theme": false,
    "copyright_agent": null
  }
  ```
  `copyright_agent` is `null` until [`backend/copyright_agent.json`](../../backend/copyright_agent.json) is fully filled in, then `{ "name", "address", "phone", "email", "designation" }` (all public: the statute asks for them on the site, and the Terms of Service shows them).
- **Evaluation semantics**: Reads `ENABLE_MAP_STUDIO` and `ENABLE_AERO_THEME` dynamically (`1`/`true`/`yes`/`on` → `true`; `0`/`false`/`no`/`off`, unset, empty, or unrecognized → `false`, failing closed). When `map_studio` is `false`, `_StudioFeatureRoute` in [`backend/api/studio.py`](../../backend/api/studio.py) short-circuits every `/api/studio/maps/*` route with `404 Not Found` prior to body parsing or authentication.

See [Runtime Feature Flags](../architecture/feature-flags.md) for full lifecycle details.

---

## Detailed Specifications: Map Pack Resources

The `/api/maps` router (`backend/api/maps.py`) serves standalone 4-layer Map Packs loaded through `storage.map_store.MapStore` (`SupabaseMapStore` backed by `public.map_packs` JSONB + `map-assets` Storage / `MAP_ASSETS_BASE_URL` with local disk fallback via `LocalFileMapStore`, controlled by `MAP_STORE_BACKEND`).

- **`GET /api/maps` & `GET /api/maps/{map_id}`**: Returns `MapManifest` JSON with `layers.nodes`, `layers.geometry`, `layers.style`, optional `layers.openings`, and `layers.art.{defs,background,overlay,foreground}` resolved to HTTP paths under `/api/maps/{map_id}/...`. `GET /api/maps/{map_id}` adds the pack's version to each of them as `?v=<version>` and is sent with `ETag` and `Cache-Control: public, no-cache`. Each look in `skins` has its `art` slots resolved the same way, and `defaultSkin` is passed through (see [Map Looks](../features/map-looks.md)). A manifest whose looks do not fit its `style.json` answers `400`.
- **`GET /api/maps/{map_id}/{nodes|geometry|style|openings}`**: Returns the corresponding layer JSON with `ETag` (`If-None-Match` -> `304 Not Modified`). `Cache-Control` is `public, max-age=31536000, immutable` when `?v=` names the pack's current version, else `public, no-cache`; a draft's is `private, no-store` (see [Caching & Pack Versions](../architecture/map-agnostic-engine.md#caching--pack-versions)).
- **`GET /api/maps/{map_id}/art/{asset_path}`**: Serves `.svg`, `.png`, and `.webp` assets from the private `map-assets` bucket (or local `art/` directory) with strict path-traversal and MIME checks (`400` on invalid path/extension, `404` when missing), enforcing `_readable(map_id, current_user)` so unpublished drafts return `404` to non-owners and `private, no-store` to owners, with the same `ETag` and `?v=` cache rules as the layers.

---

## Detailed Specifications: Lobby & Multiplayer Management

### 1. `GET /api/games`
Returns the public multiplayer matches. A private campaign and a sandbox (saved or draft) are never listed: players find their own private games and saved sandboxes with `GET /api/games/mine`, and others join a private campaign by its id and passcode. If Supabase cannot be read, the list comes from memory and the call still succeeds. A saved game whose stored summary is unreadable is withheld, never listed as a public game. Requests that arrive while a table read is in flight share that one read.

#### Response (`List[MultiplayerGameSummary]`):
```json
[
  {
    "game_id": "game_1901_alpha",
    "name": "Balkans Bloodbath 1901",
    "scenario_id": "standard_1901",
    "created_by": "Archduke",
    "creator_id": "usr_9988",
    "is_sandbox": false,
    "status": "waiting",
    "phase": "Movement",
    "season": "Spring",
    "year": 1901,
    "claimed_powers": {
      "AUSTRIA": "usr_9988",
      "RUSSIA": "usr_7711"
    },
    "participants": {
      "AUSTRIA": { "user_id": "usr_9988", "display_name": "Archduke", "power": "AUSTRIA", "joined_at": "2026-11-03T14:00:00Z" },
      "RUSSIA": { "user_id": "usr_7711", "display_name": "TsarNicholas", "power": "RUSSIA", "joined_at": "2026-11-03T14:05:00Z" }
    },
    "created_at": "2026-11-03T14:00:00Z"
  }
]
```

---

### 1a. `GET /api/games/browse`
Pages through the public matches for the lobby browser. Needs no sign-in, and lists the same games as `GET /api/games`. Each row names the host by display name only: it carries no emails, user ids or participant records.

#### Query parameters
| Name | Default | Meaning |
| :--- | :--- | :--- |
| `seats` | `open` | `open`: at least one unclaimed power and not completed. `full`: every power claimed. `all`: both, and completed games. |
| `countries` | *none* | Comma-separated powers (`FRANCE,ITALY`, any case). Keeps games where **every** listed power is unclaimed. An unknown name answers `422`. |
| `turn_op` | *none* | `at`, `before` or `after`. Needs `year`. |
| `season` | *none* | `Spring`, `Fall` or `Winter`, ordered in that sequence within a year. Without it the turn filter compares years only. |
| `year` | *none* | `1901` or later. |
| `page`, `page_size` | `1`, `10` | Pages start at 1. `page_size` is at most 50. A page past the end is empty. |

Games with an open seat come first, then the most recently played (`last_moved_at`, then `created_at`).

#### Response (`LobbyBrowsePage`):
```json
{
  "games": [
    {
      "game_id": "mp_bbc66b",
      "name": "Friday Night 1901",
      "status": "active",
      "season": "Fall",
      "year": 1903,
      "phase": "Movement",
      "host_name": "Gage",
      "created_at": "2026-11-03T14:00:00+00:00",
      "last_moved_at": "2026-11-10T21:12:40+00:00",
      "claimed_powers": ["FRANCE", "RUSSIA", "TURKEY"],
      "open_powers": ["AUSTRIA", "ENGLAND", "GERMANY", "ITALY"],
      "draw_pending": false
    }
  ],
  "total": 14,
  "page": 1,
  "page_size": 10
}
```

---

### 1b. `GET /api/games/mine`
Returns every game the caller holds a seat in or owns, as `List[MultiplayerGameSummary]`, including private campaigns and saved sandboxes. Draft sandboxes are left out. The caller comes from the `Authorization: Bearer <token>` header; without one it answers `401`. It lists only the caller's own games, so it shows no one else's private campaign.

This is the only response whose summaries carry `board` (a `BoardPreview`: province ownership as the map colors it, home land nobody has claimed included, and unit positions, never orders), for the map on the homepage. Every other summary response, the lobby socket included, sends `board: null`. `deadline` is the Unix time the running phase clock ends, or `null`.

---

### 2. `GET /api/games/{game_id}`
Returns details and participant metadata for a specific multiplayer match lobby. Answers `404` if the game was deleted from Supabase, and `503` if it is not in memory and Supabase cannot be read.

- **Headers**: `Authorization: Bearer <token>` *(optional)*, `X-Passcode` *(optional)*.
- **Private matches**: a caller who is neither seated nor gives the right passcode gets a redacted summary (`name` `"Private campaign"`, no `participants`, `creator_id` or board) that still says `has_passcode`, so a link can ask for it. A wrong passcode counts toward the lockout (`429`).
- **Account ids**: a participant's `user_id` and the `creator_id` are `""` unless they are the caller's own. This holds for every summary the server sends.

#### Response (`MultiplayerGameSummary`):
```json
{
  "game_id": "mp_9f2a4b",
  "name": "Secret Congress 1901",
  "status": "waiting",
  "season": "Spring",
  "year": 1901,
  "phase": "Movement",
  "created_by": "Archduke",
  "creator_id": "usr_1020",
  "created_at": "2026-11-03T20:00:00Z",
  "participants": {},
  "finalized_powers": [],
  "surrendered_powers": [],
  "is_sandbox": false,
  "is_private": true,
  "has_passcode": true
}
```

---

### 2a. `POST /api/games/{game_id}/unlock`
Checks a private match's passcode from the `X-Passcode` header and returns its sanitized `MultiplayerGameSummary`. Unlike `GET /api/games/{game_id}`, this check never bypasses for hosts or seated players.

- **Headers**: `X-Passcode` *(required when `has_passcode` is `true`)*, `Authorization: Bearer <token>` *(optional, used to check active host bans)*.
- **Non-passcoded matches**: if `has_passcode` is `false`, returns the sanitized summary directly.

| Status | When |
| :--- | :--- |
| `403` | Missing/wrong passcode, or the signed-in caller has an active host ban on the passcoded match. |
| `404` | Game does not exist. |
| `429` | Client exceeded the [passcode limit](#passcode-limit) (10 wrong tries in 10 minutes). |
| `503` | Game is not in memory and Supabase cannot be read. |

---

### 3. `POST /api/games`
Creates a new multiplayer game room (public or private) and automatically assigns the creator's power seat.

#### Request (`CreateGameRequest`):
```json
{
  "name": "Western Front 1901",
  "creator_power": "FRANCE",
  "map_id": "europe_1901",
  "user_id": "usr_1020",
  "display_name": "Napoleon",
  "is_private": true,
  "passcode": "Secret1901",
  "clock": { "mode": "long", "movement_minutes": 4320, "retreat_minutes": 1440, "adjustment_minutes": 1440 },
  "rules": { "press": "public" }
}
```

`clock` is the match's pace (`TimerSettings`, see [Turn Clock](../features/turn-clock.md#pace-live-long-term-or-no-clock)). Left out, the match has no clock (`mode: "off"`). It takes only what the new game page offers, else `422`: a live clock needs exactly three `vote_minutes` from 10 to 60 in steps of 5 and Retreats and Builds of 5 to 30 minutes in steps of 5; a long-term clock needs Orders, Retreats and Builds of 1 to 7 whole days. The clock starts at `POST /api/games/{game_id}/start`.

`rules` holds the game options the host picked on the new game page (`GameRules`, see [New Game Page & Game Options](../features/new-game.md#game-options)). Every field is optional and defaults to a classic game, so leaving `rules` out creates the game every earlier client created. The rules are fixed from then on, recorded on `GameState.rules` and on the returned summary. `rules.inactive_powers` leaves countries out: they start with no units and neutral home centers, and `POST /api/games/{game_id}/join` refuses their seat with `409`. It answers `422` for a country not on the map, a repeat, the host's own country (when one is named), or fewer than two countries left to play. `rules.starting_forces` `choose` starts the match on a Setup turn with an empty board (see [Starting forces](../features/new-game.md#starting-forces)); it answers `422` on a map whose starting units do not all stand in their own home centers.

`creator_power` is optional. Left out (as the new game page sends it), the host has no seat and claims one in the waiting room ([The host's seat](../features/new-game.md#the-hosts-seat)); named, the host is seated there at once. `rules.assignment: "random"` draws the countries at Start ([Random draw](../features/new-game.md#random-draw)): `creator_power` is then ignored, the host signs up to the pool like anyone else, and `start_unlock` is stored as `full`.

The match is created with status `pregame`: it waits in its [waiting room](../features/new-game.md#waiting-room) until the host calls `POST /api/games/{game_id}/start`. Until then every turn action on it answers `409` (orders, finalizing, resolving, the clock, admin turn controls and board edits, Hypothetical Mode and scenario loads). Press is open to the seated players as the [waiting room chat](../features/new-game.md#waiting-room-chat).

| Status | When |
| :--- | :--- |
| `404` / `400` | `map_id` names no map, or a broken one. |
| `422` | `creator_power` is not on the map; a private game has no passcode; `name` is over 80 characters or `passcode` over 64; a rule has an unknown value; the map cannot play a Setup turn (`starting_forces` `choose`). |
| `429` | Per-user burst limit (5 creations per 60 s), open hosted match cap (15 unfinished `pregame`/`waiting`/`active` games), or server game capacity (`MAX_ACTIVE_GAMES`) reached with no idle persisted game to unload. |

---

### 4. `DELETE /api/games/{game_id}`
Deletes a game from Supabase and then evicts it from memory. Ownership and lifecycle rules are enforced by `require_can_delete_game`:
- **Private hypothetical sandboxes** (`PRIVATE_SANDBOXES`): only the holder of the parent match's seat (`require_own_seat`); fails closed (`403`) if the parent summary is missing.
- **Saved and draft sandboxes** (`is_sandbox=True`): only the creator (`401` unauthenticated, `403` non-owner; guest-owned sandboxes are deletable without auth only when `guest_seats_allowed()` is enabled in local dev/tests).
- **Regular multiplayer games** (`is_sandbox=False`): only the host (`401` unauthenticated, `403` non-host) and only while still in the unstarted waiting room (`status == "pregame"` and not game over); started or completed matches answer `409`.
- Fails closed (`403`) when `lacks_summary(game_id)` is true or when `creator_id` is missing/empty (`401` unauthenticated, `403` non-host/non-owner).
- Answers `503` if the game is not in memory and Supabase cannot be read, or if the Supabase delete itself fails (leaving in-memory state and the lobby intact, #1023).

---

### 5. `POST /api/games/{game_id}/join`
Claims an open Great Power seat for a user. Once a non-sandbox match has started, attempting to switch directly to another open seat while already holding one is rejected with `409 Conflict`, also when the match has dropped below two players and reads `waiting`; only a `pregame` waiting room allows switching. An empty seat of a finished match answers `409`; re-entering a seat the caller already holds still works. In the waiting room of a game whose countries are drawn (`GameRules.assignment` `random`), `power` may be left out and is ignored: the server signs the caller up to the pool, keeping the place they hold or taking the first free one, and answers `409` *The pool is full.* when none is left. Otherwise a request without `power` answers `422`. In the waiting room, an account the host has removed twice answers `403` until the match starts. In the response, `state.active_power` is the power the caller just claimed; the shared game is not changed, so other players are unaffected. Claiming an open or vacated seat stamps a fresh `joined_at` and resets that power's press read cursors so inherited press starts unread; re-entering an already held active or surrendered seat preserves `joined_at` and existing read cursors. If the campaign is private (`has_passcode: true`), the correct `passcode` must be provided unless the user is already a confirmed participant. A wrong passcode counts towards the [passcode limit](../architecture/identity-and-auth.md#private-match-passcodes) and answers `403`; once the limit is reached, `429`.

#### Request (`JoinGameRequest`):
```json
{
  "power": "FRANCE",
  "user_id": "usr_1020",
  "display_name": "Napoleon",
  "passcode": "Secret1901"
}
```

---

### 6. `POST /api/games/{game_id}/release-seat` and `/hide`
`POST /api/games/{game_id}/leave` has been retired and split into single-purpose routes (deleting a saved sandbox uses `DELETE /api/games/{game_id}`):

- **`release-seat`** (`ReleaseSeatRequest`: `{ "user_id"?, "power"? }`): frees the caller's seat in a `pregame` waiting room (nothing goes into Civil Disorder). If the host releases their seat, the host role passes to the longest-seated player, and an empty waiting room is deleted. Refused with `409` on a live match (pointing to `/surrender`), finished match, or sandbox.
- **`hide`** (`HideGameRequest`: `{ "user_id"?, "power"? }`): stamps `hidden_at` on the caller's seat(s) in a finished match, removing it from `GET /api/games/mine` while preserving history and career stats. Refused with `409` if the match has not finished.

---

### 7. `POST /api/games/{game_id}/surrender`
- **`surrender`** (`SurrenderRequest`: `{ "power", "user_id"? }`): concedes command of a Great Power into **Civil Disorder**, frees the seat, records the surrender in `surrendered_participants` and `game_bans` (barring the player from rejoining any seat in that match with `403`, while keeping private-match spectator access), evicts any ephemeral `sbx_*` Hypothetical Mode branch, refreshes the clock, and returns a spectator-masked `GameBootstrapResponse`.

---

### 7a. `POST /api/games/{game_id}/start` and Participant Moderation (`/kick`, `/ban`, `/unban`, `GET /bans`)
The host's waiting room start control lives in `backend/api/waiting_room.py`, and unified participant moderation (waiting room and mid-match) lives in `backend/api/participants.py`. Both require the caller to be the match's creator (`is_creator`, `403` otherwise; `409` on sandboxes). Each mutating route saves the match, broadcasts it per viewer, refreshes the lobby, and returns a viewer-masked `GameBootstrapResponse`.

- **`start`** (`StartGameRequest`: `{}`): `409` if not `pregame` or while the start rule (`GameRules.start_unlock`) is not met (*A game needs at least two players to start.* or *This game starts once every country has a player (n of N).*). On success the status becomes `active` and the clock starts at the chosen pace. In a match with no press (`GameRules.press` `none`), Start deletes the waiting room chat (`503` if that delete fails). In a draw game, Start needs a full pool and deals the countries at random.
- **`GET /api/games/{game_id}/bans`** (`GameBansResponse`): host-only (`403` otherwise). Returns active `GameBan` records (`reason`: `"host_ban"` or `"surrender"`) with profile display names resolved at read time.
- **`kick`** (`KickParticipantRequest`: `{ "power": "RUSSIA" }`): frees that seat (`404` if empty, `400` for the host's own seat, `409` if finished). In the waiting room the seat opens immediately; mid-match, the power enters **Civil Disorder**, `sbx_*` copies are evicted, an `admin_log` entry is recorded, and `everyone_is_ready` is checked. Kicked players may still spectate and rejoin.
- **`ban`** (`BanParticipantRequest`: `{ "power"?, "target_user_id"? }`): frees any held seat (entering **Civil Disorder** mid-match), records/updates the single `GameBan` for `(game, user)` with `reason="host_ban"`, blocks future seat claims (`403`), and revokes the private-game passcode bypass (`seated_or_host`). Banned players may still spectate public games (or private games with the passcode).
- **`unban`** (`UnbanParticipantRequest`: `{ "target_user_id" }`): host-only (`403` otherwise, works even if the host surrendered). Stamps `lifted_at` on the active ban (and `ban_lifted_at` on any matching surrender record) so the player may claim a free seat via `join`. Replaces the retired `/remove-player` and `/lift-surrender-ban` routes (`404`).

---

### 7b. `POST /api/games/{game_id}/acknowledge-game-over`
Stamps `participants[power].game_over_seen_at` (ISO-8601 UTC) for the calling seated participant when they witness the Game Over modal, starting the 24-hour post-witness grace period before the campaign leaves their active list.

- **Authorization**: Requires authentication (`401`) and a claimed seat in the match (`403` for non-participants) on multiplayer games; rejects with `409` if the match has not concluded yet (a win or an agreed draw). Preserves the original `game_over_seen_at` timestamp on repeated calls.

---

### 7c. `POST /api/games/{game_id}/draw/propose`, `/draw/accept`, `/draw/decline`
Unanimous draws (see [Game Over & Turn History](../features/game-over-and-history.md#draws)). The caller's power always comes from their own seat: `power` only picks among the caller's seats (`caller_holds_seat`, `403` otherwise).

- **Propose** (`DrawProposeRequest`: `{ "power": "FRANCE" }`): the members are every power still in the game (`remaining_powers`: seated, not surrendered, holding a supply center or a unit), in map order. `powers` is optional; a client that names the others must name all of them. `422` if there are fewer than two powers still in the game, if `powers` leaves a remaining power out, or if it names (or the caller is) a power no longer in the game. `409` if a draw is already proposed, the game is over, or the match is not a live multiplayer match (sandboxes, drafts, waiting lobbies). The response's `draw_proposal` is `{ proposer, powers, accepted: [proposer], season, year, phase }`.
- **Accept** (`DrawResponseRequest`: `{ "power": "ENGLAND" }`): `409` if no draw is proposed for the current turn, `403` if `power` is not a member. When every member has accepted, the members are checked again against the powers still in the game (`409`, and the proposal withdrawn, if they differ, for instance because a new player took a seat) and the game ends: `draw_powers` is set, the clock and proposal cleared, the summary marked `completed`, the result recorded and the state broadcast.
- **Decline** (`DrawResponseRequest`): any member, the proposer included, withdraws the proposal.
- A proposal also lapses when its phase resolves or a member leaves or surrenders. Every change is broadcast to the match like any other state change, through `sanitize_game_state_for_viewer`; the proposal itself is public.

---

### 8. `POST /api/games/solo-sandbox`
Mints an isolated, ephemeral draft sandbox session (`solo_<8-hex>`), resumes an existing draft sandbox when `?resume_game_id=<id>` is passed (or when an authenticated user already owns an unpromoted draft), or exports a snapshot of an active game when `?source_game_id=<id>` is passed. Studio playtest calls the same helper (`create_or_resume_solo_sandbox`). Since #569 no frontend control calls this route: the lobby's New Sandbox and a board's Save Sandbox both go through `POST /api/games/save-sandbox`.

- **Authentication**: Enforced via `resolve_seat_user(current_user, None)` in both `create_or_resume_solo_sandbox` and `export_game_to_solo_sandbox` (also protecting Studio playtest). On hosted servers (`guest_seats_allowed()` is false), unauthenticated callers receive `401` before any store lookup, capacity check, or database write. Local dev/test mode still allows guest drafts.
- **Board-State Export (`?source_game_id=`)**: When called with `source_game_id`, validates view access (checking the `X-Passcode` header for private campaigns), sanitizes multiplayer state via `sanitize_game_state_for_viewer` so rival orders remain masked to `HOLD`, deletes/overrides any prior draft sandbox held via `resume_game_id` or account lookup, and initializes a new draft sandbox from that snapshot (`is_sandbox=True`, `is_draft=True`, no clock). The draft's turn history is copied too (`collect_export_history`): the source's resolved phases, and when the source is a private `sbx_` copy, the real match's phases followed by the hypothetical ones stepped on the copy.
- **Draft Isolation & Resumption**: Sets `is_sandbox=True` and `is_draft=True`. Draft sandboxes are completely isolated per visitor/player. A later call resumes the same draft (via `resume_game_id` or account lookup) until the user exports another board, resets the board, or promotes it via Save Sandbox.
- **Lobby & WebSocket Exclusion**: Sandboxes, drafts or saved, are filtered out of public `/api/games` listings, `/api/games/browse` and `/ws/lobby` broadcasts, ensuring that no sandbox is discoverable or shared by other players. A saved one appears to its owner in `GET /api/games/mine`.
- **Capacity & Eviction**: When total active games approach `MAX_ACTIVE_GAMES`, unpromoted draft sandboxes are prioritized for memory eviction before rejecting new rooms.
- **Promotion Flow**: Once the user chooses to keep the sandbox, `POST /api/games/save-sandbox` promotes the draft session in-place (`is_draft=False`) without creating duplicate games.

#### Response (`GameBootstrapResponse`): `{ state, provinces, summary }`, where `summary` is:
```json
{
  "game_id": "solo_f47ac10b",
  "name": "Draft Tactical Sandbox (Spring 1901)",
  "status": "active",
  "season": "Spring",
  "year": 1901,
  "phase": "Movement",
  "created_by": "guest",
  "creator_id": null,
  "created_at": "2026-11-09T22:00:00Z",
  "participants": {},
  "finalized_powers": [],
  "surrendered_powers": [],
  "is_sandbox": true,
  "is_draft": true,
  "is_private": false,
  "has_passcode": false
}
```

---

### 9. `POST /api/games/save-sandbox`
Saves a board to the caller's account as a sandbox. `game_id` (required) names the board: a board's Save Sandbox sends the board (or its Hypothetical Mode copy). The lobby's New Sandbox uses `POST /api/games/new-sandbox` instead.

- **In-Place Draft Promotion**: If `game_id` refers to an existing draft sandbox (`is_draft=True`, such as `solo_<uuid>`), the endpoint promotes it in-place rather than cloning: sets `is_draft=False`, updates the name to the caller's chosen custom name (from `SaveSandboxRequest.name`), and sets `creator_id` and participant metadata to the authenticated user.
- **Cloning Live Matches or Scenarios**: If saving from a multiplayer match or a saved sandbox, a new copy is created under a `saved_` prefix. A saved copy is never masked, so a live match is copied only as the caller may see it: their own orders, everyone else holding, and no turn clock. The copy keeps the source's resolved history (`collect_export_history`); saving from Hypothetical Mode keeps the real match's phases and then the hypothetical ones.
- **Access Control**: A saved sandbox belongs to the account that saved it (`creator_id`). Every HTTP route that names it, by path or `?game_id=`, answers `401` without a token and `403` for anyone else, and its game socket closes with `4403`. That covers viewing, orders, resolving, the sandbox and admin tools, joining, copying and deleting. A sandbox saved by a guest (no account id) stays open, as a guest's seat does.

#### Request (`SaveSandboxRequest`):
```json
{
  "name": "Burgundy Opening Analysis",
  "user_id": "usr_1020"
}
```

### 10. `POST /api/games/new-sandbox`
The lobby's **New Sandbox**. Builds a fresh `standard_1901` board on the server (Spring 1901, France active, default orders, no history, no clock) and saves it as a `saved_<8-hex>` sandbox owned by the caller, exactly as `save-sandbox` files a copy.

- **Auth**: signed in only. `401` without a token; the owner is the token's user, never a body field.
- **Capacity**: `429` when the server holds `MAX_ACTIVE_GAMES` and no idle persisted game can be LRU-unloaded (see [Runtime & Infrastructure Model](../architecture/runtime-and-infrastructure.md#single-instance-scale-to-zero-model)).
- **Response**: the new sandbox's summary, through `sanitize_summary_for_viewer`. The app then opens it.

#### Request (`NewSandboxRequest`):
```json
{
  "name": "Burgundy Opening Analysis",
  "display_name": "alice"
}
```

### `POST /api/account/magic-link`, `POST /api/account/password-reset`, and `POST /api/account/login`
Unauthenticated sign-in routes using either an email address or a username (`identifier`). Rate-limited (`429` when exceeded):

- **`magic-link`** (`MagicLinkRequest`: `{ "identifier", "redirect_to"? }`): validates `redirect_to` against `FRONTEND_ORIGIN` / `PUBLIC_APP_URL` and their HTTPS `www`/apex sibling (falling back to the request's own `https` `Host` origin only when both env vars are unset in single-container deploys; `400` on disallowed origin) and sends a Supabase magic link without disclosing whether the account exists or its email (`503` if Auth is unavailable).
- **`password-reset`** (`PasswordResetRequest`: `{ "identifier", "redirect_to"? }`): uses the same `redirect_to` validation (`400` on disallowed origin), per-IP sliding window (`10` / `10 min`), and Supabase email cooldown handling (`429`) to send a recovery link without disclosing whether the account exists or its email (`503` if Auth is unavailable).
- **`login`** (`LoginRequest`: `{ "identifier", "password" }`): enforces per-`(IP, identifier)` (`10` failures / `10 min`) and un-cleared per-IP (`25` failures / `10 min`) failure buckets, returning `LoginResponse` (`{ "access_token", "refresh_token" }`), `401` on invalid credentials, and `503` if Auth is unavailable.

### `PATCH /api/account/profile`
Updates the signed-in caller's public `display_name` (2–24 characters, `@` rejected with `422`). Requires a valid Bearer token (`401` otherwise). Persists to `public.profiles` in Supabase **before** updating the in-memory `PROFILE_NAMES` cache (`409` when another account has the name, ignoring case and spacing; `503` on DB failure), syncs the caller's `display_name` across all loaded games they participate in, created, or acted on as admin, and broadcasts masked per-viewer game updates and lobby updates.

#### Request (`UpdateProfileRequest`):
```json
{
  "display_name": "Metternich"
}
```

#### Response (`UpdateProfileResponse`):
```json
{
  "status": "ok",
  "display_name": "Metternich",
  "updated_games": 2
}
```

### `GET` / `PUT /api/account/name`
Reads or updates the signed-in caller's private `full_name` in `public.profiles` (never exposed on public profiles or game summaries). Requires a valid Bearer token (`401` otherwise). `PUT` trims and collapses whitespace; an empty/whitespace-only string or `null` clears it to `null`, and values over 80 characters return `422` (`503` on DB failure).

#### Request (`UpdateFullNameRequest`, `PUT` only):
```json
{
  "full_name": "Klemens von Metternich"
}
```

#### Response (`UpdateFullNameResponse`):
```json
{
  "status": "ok",
  "full_name": "Klemens von Metternich"
}
```

### `PUT /api/account/portrait`
Sets or clears the signed-in caller's profile `avatar_url` using a bundled public-domain WWI leader portrait ID (`^[a-z0-9_]{1,40}$`, resolving to `/portraits/<portrait_id>.jpg`), or `null` to remove it. Requires a valid Bearer token (`401` otherwise; `422` on invalid `portrait_id`). Updates the in-memory `PROFILE_META` cache and persists `avatar_url` to `public.profiles` in Supabase.

#### Request (`UpdatePortraitRequest`):
```json
{
  "portrait_id": "pershing"
}
```

#### Response (`UpdatePortraitResponse`):
```json
{
  "status": "ok",
  "avatar_url": "/portraits/pershing.jpg"
}
```

### `DELETE /api/account`
Deletes the signed-in caller's account ([Account Deletion](../features/account-deletion.md)). Requires a valid Bearer token (`401` otherwise). **Who is deleted comes only from the token**: the route takes no body, and anything sent is ignored, so a player cannot delete anyone else. A token whose account was already deleted gets `401` from then on, here and on every other route.

The server first finds every game the account holds an active seat in or hosts (memory, then `game_participants` / `multiplayer_games` in Supabase) and loads each one; a failed read answers `503` with nothing changed. It then strips the id from stored admin logs (`rpc/forget_account`; `503` with nothing changed if it fails) and deletes the Supabase Auth user with the service role key (`502` with the account still active if Auth refuses, though admin-log references were already scrubbed; an already deleted user counts as done). Only then, in memory and persisted through `persist_game`:

- **Live match**: the caller's seats are removed and their powers put into civil disorder, as `POST /api/games/{game_id}/surrender` does; the caller's private `sbx_` copies of those seats are evicted; the creator id is cleared; the match is broadcast through the usual per-viewer masking and resolves if everyone left is ready. A match left with no players is deleted.
- **Finished game**: the seat stays, its `user_id` becoming `deleted-account` and its name "Former envoy", so the game's history and statistics are unchanged.
- **Sandbox the caller owns**: deleted.
- **Admin logs**: `actor_id` and `acknowledged_by` lose the caller's id.

The database cascades the rest: `profiles` is deleted; seat rows, `game_bans` references (`user_id`, `banned_by`, `lifted_by`), `host_user_id` and `map_packs.author_id` are set null. `game_results` holds no user ids and is untouched.

#### Response (`DeleteAccountResponse`):
```json
{
  "status": "deleted",
  "vacated_games": 1,
  "detached_games": 2,
  "deleted_games": 1
}
```

### Phase Clock: `POST /api/games/{game_id}/timer/...`

The rules are in [the rulebook reference](../guides/rulebook-reference.md#9-turn-clock). The state is `GameState.timer`, which stays `null` until the host starts the clock, so matches without one are untimed.

- **`start`**: Creator only, like `/api/adjudicate`. `409` if the clock is already running, or the match is not active.
- **`vote`**: Body `{ "power": "FRANCE", "choice": "15" }`, where `choice` is one of the open vote's `vote_minutes` (as a string) or `"pause"`. Any other length is `400`, and a `choice` that is not a length at all is `422`. A player can change their vote until it closes. The vote closes once every player has voted.
- **`extend`**: Body `{ "power": "FRANCE", "active": true }`. Set `active` to `false` to take the request back. The time is added once enough players have asked, and the requests then reset.
- **`ready`**: Same body as `extend`. Once every player is ready a new vote opens. `409` during a host pause.

Each player route runs `require_timer_player`: it fails closed on `lacks_summary(game.game_id)` (`403`) and verifies seat authorization (`verify_power_authorization`) *before* inspecting `game.timer`, then answers `403` for a power that is not playing and `409` if the clock is in a different stage.

**Host overrides** (`/api/admin/timer/*?game_id=<id>`, [`backend/api/admin_timer.py`](../../backend/api/admin_timer.py), issue #393). Like the other admin routes (rollback, set-turn, board-edit) they live under `/api/admin/` and name the match with `?game_id=`; only `start` stays with the players' routes above. Creator only (`401` signed out, `403` for anyone else). `409` on a sandbox or a finished game, and (except `settings`) when the match has no clock. Each adds an `[ADMIN OVERRIDE]` line to `turn_history` and an `AdminActionLogEntry` for the players to acknowledge, then saves and broadcasts. See [Turn Clock: Host Overrides](../features/turn-clock.md#host-overrides).

- **`pause`**: `stage = "paused"`, `host_paused = true`, clearing votes, ready-ups and extension requests. `409` if already host-paused.
- **`resume`**: Only while `paused` (by the host or a vote). Starts the phase's clock afresh: a new vote in Movement, the fixed clock otherwise.
- **`deadline`**: Body `TimerDeadlineRequest`, exactly one of `{ "seconds_left": 600 }`, `{ "adjust_seconds": -60 }` (running clock only, else `409`) or `{ "deadline": 1795000000 }` (Unix seconds). The clock runs to it from any stage, ending a vote or lifting a pause. It must leave at least 10 seconds and at most 30 days (`400`). None, several fields, or non-finite floats (`NaN`/`Infinity`, `allow_inf_nan=False`) answer `422`.
- **`stop`**: `timer = null`. The host can `start` it again.
- **`settings`** (`PUT`): Body `TimerSettings` `{ "mode": "live", "vote_minutes": [10, 45], "movement_minutes": 4320, "retreat_minutes": 5, "adjustment_minutes": 5, "vote_window_seconds": 60 }`. `mode` is `off`, `live` or `long`, `vote_minutes` holds 1 to 3 distinct lengths of 1 minute to 30 days (sorted on save), `movement_minutes`, `retreat_minutes` and `adjustment_minutes` 1 minute to 30 days each, `vote_window_seconds` 15 to 3600 (`422` otherwise). `409` if nothing changes. Applies from the next vote or phase.

While players are connected, the game WebSocket and `GET /api/game` evaluate deadlines immediately (with clients sending a WebSocket `refresh` on countdown expiry, or the fallback HTTP poll when there is no socket). When all players are offline, `POST /api/internal/tick-deadlines` (authenticated with a constant-time `Authorization: Bearer <INTERNAL_TICK_SECRET>` check; `503` if unconfigured, `401` if invalid) is invoked by Supabase `pg_cron` + `pg_net` only when `multiplayer_games.next_timer_at <= now()`. It resolves up to 25 overdue active matches and returns only aggregate counts (`checked`, `advanced`, `skipped`, `errors`)—never exposing room IDs, orders, or masked state.

---

### `GET` / `PUT /api/notifications/settings`
The caller's notification channel settings ([Turn Emails](../features/notifications-and-sound.md#turn-emails)). Needs a signed-in account (`401` for a guest or no token). An account with no stored row reads as email on and push off, and the first read makes its row. `push_on_adjudication` is stored now for Web Push (#832) and is hidden in the UI until then. `delivery_enabled` is false while the server has no `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, or `PUBLIC_APP_URL`; the settings are kept either way.

#### Request (`UpdateNotificationSettingsRequest`, `PUT` only):
Send either field or both (omitted fields keep their stored value; `{}` returns `422`):
```json
{ "email_on_adjudication": false, "push_on_adjudication": false }
```

#### Response (`NotificationSettingsResponse`):
```json
{ "email_on_adjudication": false, "push_on_adjudication": false, "delivery_enabled": true }
```

---

## Detailed Specifications: Search & User Profiles

### `GET /api/search`
Scoped global search across multiplayer games, registered/active player profiles, and an extensible maps hook (`maps: []`).

- **Query Parameters**:
  - `q` *(string, max 100)*: Search term (whitespace-trimmed; empty returns empty lists).
  - `type` *(`all | games | users | maps`, default `all`)*: Restricts which categories are queried and returned.
  - `limit` *(int, `1..20`, default `5`)*: Maximum results per category.
- **Auth & Privacy**:
  - Optional Bearer token (`get_current_user`).
  - **Private/Unlisted Games**: Private campaigns are omitted unless the authenticated caller is a participant or host, or the query matches the exact `game_id` (`room_code`). On an exact-code match for a passcode-protected game, outsiders receive a redacted hit (`name="Private campaign"`, default `season`/`year`/`phase`, `player_count=0`, `open_powers=[]`, `winner=None`). Passcodes, emails, and sandbox/draft rooms are never returned.
  - **Ranking**: Exact matches rank ahead of prefix matches (`ILIKE 'q%'`), which rank ahead of substring and `pg_trgm` similarity matches. User hits include `shared_games_count` relative to the authenticated viewer and `is_self`.

### `GET /api/users/{me|username}/profile`, `/games`, and `/stats`
The user profile page loads across three lightweight endpoints so the header renders immediately, game history pagination never re-computes career statistics, and stats load independently:

- **`/profile` (`UserProfileResponse`)**: Identity header only (`username`, `display_name`, `avatar_url`, `joined_at`, `is_self`). Touches only `public.profiles` (no game or stats queries).
- **`/games` (`UserGamesResponse`)**: Viewer-aware `shared_games` and paginated `historical_games`. Loads missing game summaries in one batch (`LOBBY_COLUMNS`, never full `game_state`) and reads stored per-power lines in one batch (`503` if unreadable).
- **`/stats` (`CareerStats`)**: Aggregated career statistics across completed campaigns (`games_played`, `solos`, `draws`, `win_rate`, `survived_games`, `survival_rate`, `units_created`, `units_destroyed`, `foreign_supports_given`, `foreign_supports_received`, `favorite_nation`). Reads stored `game_power_results` in one batched query and concurrently rebuilds any missing ledgers (`503` when records cannot be read).

- **Auth & Masking**:
  - `/api/users/me/*` requires a valid Bearer token (`401` otherwise) and always sets `is_self: true` with `shared_games: []`.
  - `/api/users/{username}/*` accepts an optional Bearer token and resolves `{username}` by slug/user ID or case-insensitive display name (`404` if not found).
  - When `is_self: true` or unauthenticated, `shared_games` is empty `[]`.
  - `historical_games` excludes private campaigns unless `is_self: true` or the authenticated viewer also holds a seat in that campaign. Live unadjudicated orders and user emails are never exposed.

---

## Detailed Specifications: Statistics

### `GET /api/stats/global`
The public Statistics page ([Global Statistics](../features/game-stats.md)): numbers across every stored game record on one map.

- **Query**: `map_id` *(string, `^[a-z0-9_-]{1,64}$`, default `europe_1901`)*; anything else is `422`.
- **Auth**: none. A token is accepted and ignored.
- **Response** (`GlobalStatsResponse`): `games`, `min_games` (3), `totals` (`null` until `min_games` games), `countries`, `common_moves` (top 5 per country and season, keyed by season initial), `hot_spots` (`bounces`, `captures`, `dislodgements`, top 10 each), `heatmap` (every province with at least 3 games behind it, with all three counts and its `games`), `alliances` (`supports` and `attacks` pairs with `per_game`), `openings` (`null` until 300 games) and `openings_progress` (`games_logged`, `games_needed`).
- **Privacy**: built only from anonymous stored records. Every row comes from at least 3 games, and the response carries no game ids, room codes, user ids or names.
- **Caching**: `Cache-Control: public, max-age=60`. The server reuses a shaped page per map until `RESULTS_GENERATION` changes (a record written, removed or detached) or 10 minutes pass.
- **Errors**: `503` when Supabase cannot be read and no page is cached; with one cached, the stale page is served instead.

---

## Detailed Specifications: Match & Tactical Operations

### 7. `GET /api/game`
Bootstraps the client by returning the current `GameState` along with the complete static dictionary of all 76 `PROVINCES` (including coastline and adjacency rules).

- **Query Parameters**:
  - `game_id` *(required, string)*: The game. Leaving it out answers `422`.
  - `power` *(optional, Power)*: Picks which of the caller's own seats to view. It is checked against the caller's seat and never shows another power's orders: naming a seat you do not hold gives the same view as not naming one. In multiplayer matches, whether `waiting` or `active`, foreign unadjudicated moves are masked to default `HOLD`s, foreign diagnostic issues are excluded, and `preview` (the phase being played, resolved from the viewer's own orders with everyone else holding) is rebuilt per viewer (Fog of War). `preview` is a guess, never a resolved phase: what really happened is in `GET /api/history`. It is `null` once the game has a winner.
- **Headers**:
  - `X-Passcode` *(optional, string)*: Passcode for private campaigns (compared using timing-safe `hmac.compare_digest`). It is read from this header only: a passcode in the URL is ignored (and counts no try), because URLs end up in request logs.
  - `Authorization: Bearer <token>` *(optional)*: Identifies the caller, whose seat decides which orders they see. Signed out, a caller sees only seats claimed without an account.
- **Spectators**: a caller with no seat, signed in or not, may watch any match they can open (a private one with its passcode). They get the board with every unadjudicated order masked to `HOLD` and no issues. A spectator client names no `power`: without a token, naming a seat claimed without an account would pick that seat.
- **Access**: a private match needs its passcode unless the caller is seated in it (`403`). The passcode is checked before the clock is ticked, so a refused caller cannot resolve a deadline. <a id="passcode-limit"></a>**Passcode limit**: wrong passcodes are counted per client address and match, on every route that takes one (`GET /api/game`, `/api/history*`, `GET /api/press`, the solo-sandbox export, `join` and the game socket). After 10 wrong passcodes within 10 minutes the client gets `429` (the socket closes with `4429`), even for the right passcode, until the oldest try is 10 minutes old. A right passcode clears the count, and a missing one is refused without counting. The address is the last `X-Forwarded-For` entry (the one Cloud Run's front end adds), else the peer address (`security/passcode.py`).

#### Response (`GameBootstrapResponse`):
```json
{
  "state": {
    "game_id": "saved_3f9a1c2e",
    "season": "Spring",
    "year": 1901,
    "phase": "Movement",
    "scenario_id": "standard_1901",
    "active_power": "FRANCE",
    "units": [...],
    "orders": {...},
    "ownership": {...},
    "finalized_powers": [],
    "surrendered_powers": [],
    "issues": [...],
    "preview": {...},
    "admin_resolution": null,
    "turn_history": ["Game initialized — Spring 1901 Diplomatic & Movement Phase."],
    "builds": null,
    "retreats": null
  },
  "provinces": {
    "PAR": {
      "id": "PAR",
      "name": "Paris",
      "type": "LAND",
      "is_supply_center": true,
      "home_power": "FRANCE",
      "coasts": [],
      "army_adj": ["BRE", "PIC", "BUR", "GAS"],
      "fleet_adj": []
    }
  }
}
```

---

### `POST /api/sandbox/enter`
Starts or resumes an ephemeral Hypothetical Mode branch for `power`.

- **Multiplayer match**: only the player in `power`'s seat may open one (`403` otherwise), because the copy starts with that power's real orders and `HOLD` defaults for opponents. The response is an ephemeral `sbx_` `game_id` stored in `PRIVATE_SANDBOXES` and keyed to the real match's current `(season, year, phase)` turn (`PRIVATE_SANDBOX_TURNS`). Re-entering while the live match is still on the same turn resumes that same `sbx_` branch (including stepped hypothetical turns via `POST /api/adjudicate`), unless the live turn ended. Other users attempting to access an `sbx_` id receive `403` from `saved_sandbox_guard` (the history routes do their own check, below), and `/ws/games/{sbx_id}` closes with `4403`. The seat holder may read the copy's stepped turns through `GET /api/history` and `GET /api/history/{index}` (`require_own_seat`), so Hypothetical Mode's turn selector can list them; `GET /api/history/stats` answers `404` for an `sbx_` id.
- **Solo or saved sandbox**: keeps the game's own `game_id`, checkpoints the real state and turn history in `SANDBOX_CHECKPOINTS[game_id]` / `SANDBOX_HISTORY_CHECKPOINTS[game_id]`, and resumes any saved hypothetical branch in `SANDBOX_BRANCHES[game_id]` if still on the same real turn.

### `POST /api/sandbox/exit`
Leaves Hypothetical Mode cleanly without mutating the real game.

- **Multiplayer match (`sbx_` id)**: keeps the `sbx_` branch in memory for the duration of the current live turn (unless the caller's seat was vacated, in which case it is evicted) and returns the untouched real match state masked for the caller's seat. Non-seat callers must pass `require_view_access` (accepting `X-Passcode` on private matches) before any eviction or state read. Hypothetical moves and stepped turns never carry over to the real match, and `clear_ephemeral_sandboxes_for` erases all `sbx_` branches once the live turn resolves, resets, rolls back, sets turn, or receives admin board edits.
- **Solo or saved sandbox**: saves the hypothetical board and turn history into `SANDBOX_BRANCHES[game_id]` (while on the same real turn) and restores the real checkpoint (`SANDBOX_CHECKPOINTS` and `SANDBOX_HISTORY_CHECKPOINTS`) unchanged, so hypothetical orders and stepped turns never overwrite real orders or appear in `/api/history` or rollback checkpoints.

### 10. `POST /api/order`
Any `target_coast` on an army's order is ignored, because only fleets use coasts.

Send the optional `turn` (for example `"Spring 1901 Movement"`) to have the order refused with `409` if that turn has already resolved.

Submits or modifies a single military instruction. Automatically triggers validation and non-destructive simulation preview. For order-drafting endpoints (`/api/order`, `/api/orders/batch`, `/api/orders/clear-all`), WebSocket broadcasts and Supabase persistence run in `BackgroundTasks` after the HTTP response is sent.

In Winter `Adjustments`, both `/api/order` and `/api/orders/batch` enforce the same shared cap helper (`cap_adjustment_orders`) using each order's monotonic per-power `picked_seq`: a power keeps at most `abs(count)` `DISBAND`s and `min(count, len(homes))` `BUILD`s, and any excess reverts the least recently chosen picks back to `HOLD` or `WAIVE` (`is_explicit = false`).

#### Request (`SingleOrderUpdateRequest`):
```json
{
  "order": {
    "unit_id": "FRA_A_PAR",
    "power": "FRANCE",
    "unit_type": "A",
    "origin": "PAR",
    "origin_coast": null,
    "order_type": "MOVE",
    "target": "BUR",
    "target_coast": null,
    "aux_unit_origin": null,
    "via_convoy": false,
    "is_explicit": true
  },
  "active_power": "FRANCE"
}
```

Returns `400` if the order names a province or coast that does not exist. A real but illegal move is accepted: the validator flags it, and the engine refuses it at adjudication.

An order on a build slot must fit the slot: `404` for a slot the phase does not have (a home center that is occupied, not owned, or any slot outside Winter), and `422` for a `BUILD` whose `origin` is not the slot's own home center (`BUILD_FRANCE_BRE` builds only in `BRE`), a fleet `BUILD` in a center with no coast, or one on a split-coast center that names no coast or a coast the center does not have (`F STP`, `F STP/EC`): the server never picks a coast for the player. Otherwise the stored order and its resolution would be filed under different slots. `/api/orders/batch` also answers `422` when two orders name the same `unit_id`, so no order silently replaces another. A refused batch changes nothing.

In multiplayer matches, callers must supply a valid `Authorization: Bearer <token>` matching the participant who claimed the Great Power; the creator has no override. Attempts by opponents (the host included) or unauthenticated callers to issue orders for claimed powers return `403 Forbidden` or `401 Unauthorized`. An empty seat is in Civil Disorder, so nobody orders it (`403`). A surrendered power is in Civil Disorder too: `/api/order`, `/api/orders/batch`, `/api/orders/clear-all`, `/api/finalize` and `/api/unfinalize` answer `403` for it in a live match (a sandbox is unaffected), until another player claims the seat after it is left. Re-entering one's own surrendered seat through `join` (which a game link or Resume does) keeps it surrendered. A build slot (`BUILD_<POWER>_<PROVINCE>`) belongs to the power it names, whatever the order's `power` says, and in `/api/orders/batch` every unit must belong to the batch's `power` (otherwise `403`). Like `/api/order`, a batch may carry `turn` (e.g. `"Spring 1901 Movement"`): if the game has moved on it answers `409` and changes nothing. The client sends it when a player takes the orders of a move suggestion from press. Returned `GameState` is sanitized for the caller's own seat to preserve Fog of War.

The order contract, checked before anything is stored:

| Refusal | Code |
| :--- | :--- |
| A field (`unit_id`, `origin`, `target`, coasts, `aux_unit_origin`) longer than 64 characters | `422` |
| A province or coast that does not exist | `400` |
| An `order_type` the phase does not take (Movement: `HOLD`, `MOVE`, `SUPPORT`, `CONVOY`; Retreats: `HOLD`, `RETREAT`, `DISBAND`; Adjustments: `HOLD`, `BUILD`, `DISBAND`, `WAIVE`), checked after authorization | `422` |
| A batch of more than 200 orders | `422` |

A well-formed order that the rules forbid (a move out of reach, an army to sea, a support of itself) is accepted, reported in `issues`, and resolved as a hold, as the rulebook says.

---

### 9. `POST /api/finalize`
Attempts to lock in orders for the active power. If errors or unassigned warnings exist, finalization is halted (`requires_confirmation: true`) unless `force: true`.

In active multiplayer campaigns (`status == "active"`), if all required active powers (commanded by participants and having pending phase actions) have finalized, the engine automatically executes turn adjudication, advances season and phase, resets `finalized_powers`, and returns the newly resolved `GameState`.

On a Setup turn (a match with `starting_forces` `choose`) finalizing first turns the caller's undecided build slots into their centers' usual starting units, so confirming them never reads as a chosen Waive.

The optional `turn` (for example `"Spring 1901 Movement"`) refuses the request with `409` if that turn has already resolved, so a click just after a deadline cannot lock the player's default orders into the next phase.

#### Request (`FinalizeRequest`):
```json
{
  "power": "FRANCE",
  "force": false,
  "turn": "Spring 1901 Movement"
}
```

#### Response (`FinalizeResponse`):
```json
{
  "finalized": false,
  "requires_confirmation": true,
  "issues": [
    {
      "id": "self_bounce_BUR",
      "severity": "warning",
      "code": "SELF_BOUNCE",
      "title": "Self-Bounce in Burgundy (BUR)",
      "message": "Both FRA_A_PAR and FRA_A_MAR attack BUR with equal strength (1 vs 1).",
      "unit_ids": ["FRA_A_PAR", "FRA_A_MAR"],
      "provinces": ["BUR", "PAR", "MAR"],
      "power": "FRANCE"
    }
  ],
  "state": { ... }
}
```

---

### 10. `POST /api/adjudicate`
Permanently commits all submitted moves, resolves conflicts with the [adjudication engine](adjudicator.md), advances phase (Movement -> Retreats -> Movement -> Adjustments), updates supply center ownership in Fall, and records turn history.

In a live match, a retreat or adjustment phase that no player is involved in then plays out at once, so the response may be one or two phases further on. Movement phases always wait for the players. The same happens when `/api/finalize`, `/release-seat`, `/kick`, `/ban`, or `/surrender` completes the set of players being waited for, so a match never stalls on a player who has gone.

- **Multiplayer Security**: In multiplayer campaigns (`!is_sandbox`), manual adjudication requires authentic game creator authorization via a cryptographically signed Supabase JSON Web Token (`Authorization: Bearer <token>`). Missing, invalid, or expired tokens receive `401 Unauthorized`. Authenticated users who are not the game creator receive `403 Forbidden`. On an ephemeral multiplayer hypothetical branch (`sbx_` id in `PRIVATE_SANDBOXES`), the seat holder uses `POST /api/adjudicate` (`Step Turn Forward`) to advance only the private copy while `saved_sandbox_guard` blocks other users (`403`); the live match is untouched and real turn resolution clears ephemeral branches (`clear_ephemeral_sandboxes_for`). The response always passes through `sanitize_game_state_for_viewer` for `viewer_power_for(gid, current_user)` so rival orders never leak if a turn advances during async loading. In normal multiplayer play, turns advance automatically upon consensus finalization; on the live match this endpoint acts as an administrative host override. A draft `solo_` sandbox keeps anonymous access, and a saved sandbox is open to its owner only (see `POST /api/games/save-sandbox`).
- **Query Parameters**:
  - `game_id` *(required, string)*: The game. Leaving it out answers `422`.
  - `turn` *(optional, string)*: The turn the caller means to resolve, e.g. `Spring 1901 Movement`. If the game has already moved past it the call answers `409` and changes nothing, so a double-click or a second tab never resolves two phases. The app always sends it.
- A unit whose order the engine rejects holds in place. When a power reaches 18 supply centers the response carries `winner`, the clock stays on the deciding phase, and further calls return `409`.

---

### `GET /api/history`
Lists the phases of a game that have resolved, oldest first, for the turn selector. They come from the snapshots `/api/adjudicate` records in `public.game_phases` just before each phase resolves (the same ones admin rollback uses), and a rollback removes the phases from the restored turn onward.

- **Query Parameters**: `game_id` *(required)*. Header `X-Passcode` and `Authorization: Bearer <token>` work as for `GET /api/game`.
- **Access**: the same as `GET /api/game`. A private match needs its passcode unless the caller is seated in it (`403`). A private sandbox id (`sbx_…`) is served only to the player holding the seat it was copied from (`require_own_seat`, `403` for anyone else), because its snapshots hold that player's live orders for the match's current turn. An `sbx_` id no longer in `PRIVATE_SANDBOXES` answers `404`.
- **Secrecy**: every phase listed has resolved, so its orders are public. The current phase is never in the list.

#### Response (`List[TurnHistoryEntry]`):
```json
[
  { "index": 0, "season": "Spring", "year": 1901, "phase": "Movement" },
  { "index": 1, "season": "Fall", "year": 1901, "phase": "Movement" }
]
```

### `GET /api/history/{index}`
Returns one resolved phase from `GET /api/history`, as the board stood when it began, with **every** power's orders and how each resolved. For standard phases (`Movement`, `Retreats`, `Adjustments`), `resolution` comes from running the snapshot through the adjudicator again. For consolidated `"Admin"` snapshots (`phase: "Admin"`), `resolution` returns the stored `snap.admin_resolution` (containing the post-admin `new_units`, `new_ownership`, and `summary` audit lines) directly, with `orders` showing the before/after diff (`BUILD`, `DISBAND`, `MOVE`, `HOLD`). Same parameters and access rules as the list, and `404` for an index out of range. Only what the map needs is returned: the snapshot's clock, log and finalize marks stay on the server.

#### Response (`TurnRecord`):
```json
{
  "index": 0,
  "season": "Spring",
  "year": 1901,
  "phase": "Movement",
  "units": [...],
  "orders": {
    "FRA_A_PAR": { "power": "FRANCE", "origin": "PAR", "order_type": "MOVE", "target": "BUR", ... },
    "GER_A_MUN": { "power": "GERMANY", "origin": "MUN", "order_type": "MOVE", "target": "BUR", ... }
  },
  "ownership": {...},
  "builds": null,
  "retreats": null,
  "resolution": {
    "resolutions": {
      "FRA_A_PAR": { "succeeded": false, "bounced": true, ... },
      "GER_A_MUN": { "succeeded": false, "bounced": true, ... }
    },
    "summary": [...],
    ...
  }
}
```

### `GET /api/history/stats`
Computes and returns the Campaign Statistics & War Ledger (`CampaignStatsResponse`) for a match using only resolved snapshots in `GAME_HISTORY` and public board ownership/unit counts on the current state.

- **Query Parameters**: `game_id` *(required)*. Header `X-Passcode` and `Authorization: Bearer <token>` work identically to `GET /api/history`.
- **Access & Secrecy**: Enforces `require_view_access` (private matches require passcode or seated membership; private sandboxes `sbx_...` return `404`; saved sandboxes are restricted to their owner via `saved_sandbox_guard`). **Never reads or exposes live unresolved turn orders** (`current_state.orders`, `preview`, `issues`, or `unit_options`).
- **Finished matches**: once a multiplayer match is won, the ledger comes from its stored stats record (`public.game_results.ledger`, anonymous) instead of re-adjudicating every phase; player names and press counts are added per request after the access check. A record that no longer matches the game (`phase_count`, `winner`, `record_version`) is rebuilt and stored again, so this read may write. See [Campaign Statistics](../features/campaign-stats-and-awards.md#stored-record-of-a-finished-game).

#### Response (`CampaignStatsResponse`):
```json
{
  "game_id": "mp_abc123",
  "turns_resolved": 14,
  "powers": {
    "FRANCE": {
      "power": "FRANCE",
      "player_name": "Alice",
      "is_eliminated": false,
      "is_surrendered": false,
      "current_scs": 18,
      "peak_scs": 18,
      "scs_captured": 15,
      "scs_lost": 0,
      "units_built": 6,
      "armies_built": 4,
      "fleets_built": 2,
      "units_disbanded": 0,
      "units_destroyed": 1,
      "enemies_dislodged": 5,
      "builds_waived": 0,
      "foreign_supports_given": 2,
      "foreign_supports_effective": 2,
      "foreign_supports_received": 4,
      "foreign_convoys": 1,
      "convoys_executed": 2,
      "supports_cut": 3,
      "moves_succeeded": 24,
      "moves_bounced": 6,
      "move_success_rate": 80.0,
      "self_bounces": 0
    }
  },
  "sc_timeline": [
    { "label": "Spring 1901", "season": "Spring", "year": 1901, "counts": { "FRANCE": 3, ... } }
  ],
  "support_matrix": { "ENGLAND": { "FRANCE": 4, ... } },
  "attack_matrix": { "FRANCE": { "GERMANY": 5, ... } },
  "awards": [
    {
      "id": "iron_chancellor",
      "title": "Iron Chancellor",
      "subtitle": "Most Enemy Units Dislodged",
      "power": "FRANCE",
      "value": "5 dislodged",
      "count": 5
    }
  ],
  "openings": {
    "ENGLAND": {
      "orders": ["A LVP - YOR", "F EDI - NWG", "F LON - NTH"],
      "names": ["Northern Opening, Yorkshire Variation"]
    }
  },
  "hot_provinces": [
    { "province": "GAL", "bounces": 4, "captures": 0, "dislodgements": 0 }
  ]
}
```

`openings` holds each power's first-turn orders and the book openings they follow (`names` empty = off-book, `orders` empty = no order given; the whole map empty when the history has no first turn). `hot_provinces` lists up to 8 provinces by bounced moves into them, supply-center captures and dislodgements. Both come from the same single adjudication pass as the rest of the ledger.

---

### `POST /api/test/seed`
Seed the game state for a specific test scenario (`standard_1901`, `tactical_blunders_demo`, `spring_retreats_demo`, `winter_adjustments_demo`). Designed for LLM-driven E2E tests and local developer verification without requiring admin credentials or full manual playthroughs.

- **Seeded boards**: the body's `game_id` is required. One that has no summary gets a throwaway draft sandbox summary (not persisted), so it is a sandbox and not a summary-less game that nobody may use.
- **Security Gate**: Its own gate, separate from unsigned dev auth: only active when `ENVIRONMENT` is `development` or `test`, or `ENABLE_TEST_SEED_ENDPOINT=1`, and never on Cloud Run or under `ENVIRONMENT=production` (`runtime_mode`), whatever else is set. Returns `403 Forbidden` there or if called against a multiplayer match. The body's `game_id` gets the saved-sandbox ownership check itself (`saved_sandbox_guard` reads only the path and query).

**Request Schema (`SeedScenarioRequest`)**:
```json
{
  "scenario_id": "spring_retreats_demo",
  "game_id": "saved_3f9a1c2e",
  "active_power": "GERMANY"
}
```

**Responses**:
- `200 OK`: Returns the freshly initialized `GameState`.
- `400 Bad Request`: Unknown scenario identifier.
- `403 Forbidden`: Endpoint is disabled in production or target `game_id` is a multiplayer match.

---

## Detailed Specifications: Administrator Controls

Strictly restricted to the creator/host of the room in multiplayer matches. Authentication is cryptographically enforced via Supabase JWT Bearer tokens passed in the `Authorization: Bearer <token>` header:
- **Sandbox Bypass**: A saved sandbox (`is_sandbox=True`) needs no creator check, and is its owner's alone (`saved_sandbox_guard`); one saved by a guest, with no account id, stays open.
- **Cryptographic JWT Verification**: In multiplayer matches, requests must supply a valid Supabase JWT signed with `SUPABASE_JWT_SECRET` (HS256) or ES256. Claims (`exp`, `sub`, `aud`) are validated before trusting identity.
- **Identity is the token alone**: no `X-User-Id` / `X-User-Email` header and no `user_id` / `email` request field is read. The admin log records `actor_id` (the token's `sub`) and resolves `actor` dynamically from `PROFILE_NAMES` (`"Envoy"` if missing).
- **No summary, no access**: a game held in memory without a summary (other than a private `sbx_` copy) answers `403` to every admin action, `/api/adjudicate` included.
- **Per-game lock**: Rollback, set-turn, board-edit, and admin clock overrides (`admin_timer.py`) all execute inside `host.locked()`, which holds the non-reentrant `adjudication_lock` and re-verifies host authority on entry (see [One Resolver per Turn](../architecture/consistency-and-persistence.md#one-resolver-per-turn)).
- **Error Codes**:
  - `401 Unauthorized`: Token missing, expired, or invalid signature when accessing multiplayer admin actions.
  - `403 Forbidden`: Authenticated caller's `sub` does not match the room creator (`creator_id`).

### 11. `GET /api/admin/status`
Checks creator authorization and available timeline rollback snapshots (`AdminStatusResponse`, including `history_entries` as `{index, season, year, phase}` metadata for creators). Calls `resolve_game(gid)` directly so `404` (missing game) and `503` (DB outage) propagate instead of returning a fallback `200 OK`, enforces `require_view_access` (accepting `X-Passcode` on private matches), fails closed (`403`) if a non-sandbox game in memory lacks a summary, and omits `creator_id` for non-creators when the host id is a UUID.

---

### 12. `POST /api/admin/rollback`
Rolls back match state to a snapshot from timeline history. Accepts an optional `snapshot_index` (defaults to the most recent snapshot); rolling back to an earlier index restores that snapshot and removes it along with any subsequent snapshots. Returns `400` if history is empty or `snapshot_index` is out of range.

#### Request (`AdminRollbackRequest`):
```json
{
  "snapshot_index": 0
}
```

---

### 13. `POST /api/admin/set-turn`
Jumps the game directly to an arbitrary season, year, or phase. The turn must be a real one: Spring or Fall with `Movement` or `Retreats`, or Winter with `Adjustments`, in 1901 or later. Anything else returns `400` and changes nothing.

#### Request (`AdminSetTurnRequest`):
```json
{
  "season": "Fall",
  "year": 1902,
  "phase": "Movement"
}
```

---

### 18b. `POST /api/admin/board-edit`
Applies an atomic batch of staged Direct-Edit board mutations (`units`, `ownership`, `orders`) with optimistic concurrency checking against `expected_revision` (compared against `GameState.board_revision`), `expected_season`, `expected_year`, and `expected_phase`.
- The server writes the log's `summary_lines` from what actually changed; a client cannot supply them.
- Rejects stale commits with `409 Conflict` if the underlying board or turn (`board_revision` or season/year/phase) changed while the admin was drafting edits. Concurrent player order submissions and finalizations do not increment `board_revision` and do not trigger `409`.
- Preserves existing server orders on unimpacted units unless an explicit order override is submitted, and returns the resulting `GameState` sanitized for the calling viewer (`sanitize_game_state_for_viewer`) so Fog of War is preserved.
- Increments `state_revision` and `board_revision`, appends an `AdminActionLogEntry` to `GameState.admin_log`, consolidates consecutive `"Admin"` snapshots in `GAME_HISTORY[game_id]`, marks `HISTORY_UNSAVED`, persists to Supabase, and broadcasts over WebSocket.

---

### 18c. `POST /api/admin/acknowledge`
Marks one or more `AdminActionLogEntry` items in `GameState.admin_log` as acknowledged by the caller and persists the updated `GameState` to Supabase so the player is not re-prompted after a page reload or cold start.

A private match needs the same access as viewing it: a seat, the host, or `X-Passcode` (`403` otherwise). The request holds `entry_ids` (all entries when omitted) and, for a guest, `power`. The acknowledging identity comes from the token: its `user_id` and the seats it holds. A caller without a token is a guest: `power` is believed only for a seat claimed without an account, otherwise it is recorded as `guest`. A `user_id`, `email` or other power in the body is ignored, so nobody can dismiss another player's warning. `acknowledged_by` in the response is the id recorded. On read and broadcast, `sanitize_admin_log` keeps only the viewer's own `user_id` and the nameless tokens (a seat, `guest`), scrubbing any legacy email tokens and stripping `actor_id` so no one sees another player's id or email (see [secrecy](../architecture/secrecy-and-authorization.md)).


---

## Detailed Specifications: Press

Press is the chat of a multiplayer match. A message goes to the public box or to a private thread, told apart by `recipients`, and either may be `anonymous`:

| Kind | `recipients` | Who reads it |
| :--- | :--- | :--- |
| Public | empty | Every seated player. |
| Private thread | one or more powers | The sender and the recipients. A thread is the set of powers in it, so everyone in it can answer. |

With `anonymous` the readers are the same, but the author is hidden. An anonymous message to two or more recipients is posted in that thread and can be answered there. An anonymous message to one recipient is a *backchannel* note: the recipient's copy lists only them, and their client shows it in a receive-only Backchannel inbox rather than the signed one-to-one thread, so it cannot be answered in kind.

Rules that hold on both endpoints and on the socket:

- **Seated players send; spectators read the public box.** The caller's seat comes from their token (`viewer_power_for`). `power` only picks among the caller's own seats; naming another power's seat answers `403`. A caller with no seat (a spectator, or a host without a seat) may read the public box and nothing else, after the same passcode check as `GET /api/game`; sending answers `403`.
- **A spectator's feed is the public box alone.** `power` is `null`, and each message's `seq` is its place among public messages (`PressMessage.public_number`), so the gaps private press would leave never show. An anonymous public author always stays hidden from a spectator. A spectator never reads a private message, not even after the game. Their socket is sent new public messages the same way, with `power` `null`.
- **An anonymous author is hidden from everyone but themself**, the host included: `sender` is `null` in every other player's copy. In those copies a private message's `recipients` lists the whole thread, the author included, because the real list leaves out exactly the author. The author's own copy keeps the real recipients.
- **Game over changes nothing.** Once the game has a winner, private messages stay private, anonymous authors stay hidden and numbering is unchanged (#378). Players may keep sending press; only `orders` are refused.
- **The host's press rule holds** (`GameRules.press`, picked when the match was created). Under `public` a message with any recipient answers `403`. Under `none` every message answers `403` until the game is over, when the public box opens; private messages stay refused. Reading is never limited by the rule.
- **Before Start the public box is the waiting room chat** (status `pregame`, see [Waiting room chat](../features/new-game.md#waiting-room-chat)). Only seated players read or send it: a caller without a seat gets `403` on `GET` too, and the socket sends it to seated sockets only. Messages are signed and public without orders: recipients answer `403` (*Private messages open when the host starts the game.*), `anonymous` answers `403`, and `orders` answer `409`. The press rule does not apply yet. Every press message carries `seat_since` (the sender seat's `joined_at`; `null` to other readers and spectators on anonymous messages, shown on the author seat's own copy), so a client names the author only while the same player holds the seat. At Start the waiting-room messages become the game's public press, still marked `waiting_room`, unless the match has no press, when they are deleted.
- Sandboxes have no press: a solo or saved sandbox answers `409`, a private sandbox copy (`sbx_`) `404`. A failed Supabase read answers `503`, never an empty feed.
- A player who takes over a seat reads that seat's earlier press (private threads and sent anonymous messages included), and their fresh seat claim resets that seat's read cursors so inherited press starts unread. A private message can only go to seats someone holds, so nobody inherits a message sent to an empty seat.
- **`seq` is the reader's own count.** Each player's messages are numbered 1, 2, 3… among the messages that player may read, so its gaps show nothing about other players' private press. The game-wide count stays on the server.
- **Messages may suggest orders across all active phases.** Public press (signed or anonymous), signed private threads, and one-to-one anonymous backchannels may carry `orders` during `Movement`, `Retreats`, or `Adjustments`. Public press allows any power's units or build slots on the board (so anonymous public suggestions never reveal the author), signed private threads allow the sender and recipients, and one-to-one backchannels allow only the recipient's units or build slots. `orders` is exactly what the sender attached: the server never reads it from the game's orders and never writes it to them, so sending one changes no `GameState`. Public suggestions are included in `spectator_view` / `spectator_feed` as read-only copies. A seated recipient who wants to follow a suggestion sends their own part through `POST /api/orders/batch`.

### `GET /api/press`

| Query | Description |
| :--- | :--- |
| `game_id` | The match. |
| `power` | The caller's seat to read as. Optional for a signed-in player with one seat. A spectator names none. |
| `after` | Only messages with a `seq` above this (the reader's own numbering). |

#### Response (`PressFeed`):
```json
{
  "power": "FRANCE",
  "messages": [
    {
      "id": "5f0c…",
      "seq": 3,
      "sender": null,
      "anonymous": true,
      "recipients": ["ENGLAND", "FRANCE", "GERMANY"],
      "body": "England means to take the Channel.",
      "sent_at": "2026-11-13T22:42:10+00:00",
      "season": "Spring",
      "year": 1901,
      "phase": "Movement",
      "orders": [],
      "waiting_room": false,
      "seat_since": null
    }
  ],
  "last_read": {
    "public": 2,
    "FRANCE+ENGLAND+GERMANY": 3
  }
}
```
`last_read` is always returned for a seated caller (even when `after > 0`) and is `{}` for spectators.

### `POST /api/press`

#### Request (`PressPostRequest`):
```json
{ "power": "FRANCE", "recipients": ["GERMANY"], "anonymous": false, "body": "Support me into BUR?" }
```

With a move suggestion (`body` may then be empty):
```json
{
  "power": "FRANCE", "recipients": ["GERMANY"], "anonymous": false, "body": "",
  "orders": [
    { "unit_id": "GER_A_MUN", "power": "GERMANY", "unit_type": "A", "origin": "MUN", "order_type": "MOVE", "target": "BUR" },
    { "unit_id": "FRA_A_PAR", "power": "FRANCE", "unit_type": "A", "origin": "PAR", "order_type": "SUPPORT", "target": "BUR", "aux_unit_origin": "MUN" }
  ]
}
```

A reply to a suggestion (the recipient edits it and sends it back) adds `"reply_to_id": "<id of the earlier message>"`. The referenced message must exist and be readable by every reader of the new message (the sender and recipients, or every power for public press), else `422`; the stored id is the referenced message's own.

Each suggested order is rebuilt from the unit or build slot it names (`power`, `unit_type`, `origin` and `origin_coast` are taken from the unit or build slot, as in `POST /api/order`) and stored as explicit. Like the order endpoints, this checks that the provinces and coasts exist and belong to the current phase, not that the move is legal.

The sender is `power`, which must be the caller's own seat. The sender is dropped from `recipients`, and the rest are stored once each. The message is stamped with the turn it was sent in, sent to the sockets of the players who may read it, and saved. The response is the sender's own copy (`PressMessageView`).

| Status | When |
| :--- | :--- |
| `403` | The caller does not hold `power`'s seat, or that power has surrendered. Before Start: recipients or `anonymous`. The match's press rule forbids the message: recipients under `public` or `none`, or anything under `none` before the game is over. |
| `400` | A suggested order names a province or coast that does not exist. |
| `409` | The game is a sandbox, or `orders` are attached before Start, when the game is over or in an unsupported phase. |
| `422` | `reply_to_id` names a message that does not exist or that some reader of this message cannot read. The body is empty (with no `orders`), longer than 1000 characters, contains a non-`traitoro.us` URL/web link, or is flagged for hate by OpenAI Moderation (when `OPENAI_API_KEY` is configured), the only recipient is the sender, or a recipient's seat is empty. With `orders`: the message is an anonymous group thread (2+ recipients), a unit or build slot does not exist or belongs to a disallowed power (outside the thread, or not the recipient in a 1-to-1 backchannel), an order type does not fit the current phase or target (e.g., non-dislodged unit in Retreats, `RETREAT` without target, `BUILD_` slot outside Adjustments, inland fleet build), or a unit/slot has two orders. |
| `429` | The seat sent more than 8 messages within 10 seconds. |

### `POST /api/press/read`

Advances the caller's per-channel read cursor (`public`, `backchannel`, or canonical `POWER+POWER...` thread containing `power`) monotonically up to `seq` (clamped to the highest `seq` readable by that seat). Persists to `public.press_read_cursors` and pushes a `press_read` WebSocket update strictly to other open sockets holding that same seat.

| Query | Description |
| :--- | :--- |
| `game_id` | The match. |

#### Request (`PressReadRequest`):
```json
{ "power": "FRANCE", "channel": "FRANCE+GERMANY", "seq": 4 }
```

#### Response (`PressReadResponse`):
```json
{ "power": "FRANCE", "last_read": { "public": 2, "FRANCE+GERMANY": 4 } }
```

| Status | When |
| :--- | :--- |
| `401` | Unauthenticated caller on a hosted/account seat. |
| `403` | The caller does not hold `power`'s seat (spectators included). Surrendered seats are allowed to mark press read. |
| `404` | The game is a private sandbox (`sbx_*`) or does not exist. |
| `409` | The game is a solo or saved sandbox. |
| `422` | `channel` is malformed or names a thread `power` does not belong to, or `seq < 0`. |
| `503` | Press or cursor loading from Supabase failed. |

### `POST /api/press/{message_id}/decline`

Records a decline response card (`suggestion_action: "decline"`, `reply_to_id: message_id`) inside the same thread as a suggested-orders message (or the public box for public suggestions). Requires seat ownership and read access (`can_read`) to the referenced message; the sender cannot decline their own suggestion.

| Parameter | Where | Description |
| :--- | :--- | :--- |
| `message_id` | Path | ID of the suggested-orders press message being declined. |
| `game_id` | Query | The match. |
| `power` | Query | Optional seat selector (only selects among seats the caller holds). |

#### Response (`PressMessageView`):
Returns the declining seat's view of the new response message (also broadcast via `broadcast_press` to authorized thread members).

| Status | When |
| :--- | :--- |
| `401` | Unauthenticated caller on a hosted/account seat. |
| `403` | Caller does not hold the seat, has surrendered, or the match's press rule forbids replying. |
| `404` | Private sandbox (`sbx_*`), game or message does not exist, caller cannot read it, or the message has no `orders`. |
| `409` | The game is a solo or saved sandbox, or the caller has already declined this suggestion. |
| `422` | Caller tries to decline their own suggestion or an anonymous suggestion. |
| `429` | The seat sent more than 8 messages within 10 seconds. |
| `503` | Press loading from Supabase failed. |

### Press on the game socket (`WebSocketPressUpdate` & `WebSocketPressReadUpdate`)

A seated player's game socket receives each new message it may read, as that player may see it and numbered in that player's own feed. A socket without a seat is sent public messages only (`power: null`).

```json
{ "type": "press", "game_id": "mp_ab12cd", "power": "GERMANY", "messages": [ { "id": "…", "seq": 4, "sender": "FRANCE", "anonymous": false, "recipients": ["GERMANY"], "body": "…", "sent_at": "…", "season": "Spring", "year": 1901, "phase": "Movement", "orders": [] } ] }
```

When the player marks a channel read on one device/tab, other open sockets for that **same seat** receive `press_read` (never sent to other powers or spectators):

```json
{ "type": "press_read", "game_id": "mp_ab12cd", "power": "FRANCE", "last_read": { "public": 2, "FRANCE+GERMANY": 4 } }
```

`power` is the seat the socket connected as, so a client can drop a message meant for a seat it has since left.

---

## Detailed Specifications: Real-Time WebSocket Synchronization

### 19. `WS /ws/games/{game_id}`
Establishes a persistent, low-latency WebSocket connection scoped to a specific game room (`game_id`).

- **Query Parameters**:
  - `handshake` *(optional, `1`)*: The client sends `{"type": "auth", "token": "<jwt or null>", "passcode": "<passcode, optional>"}` as its first message, and the server waits up to 10 seconds for it. Browsers cannot set an `Authorization` header on a socket, and a token or passcode in the URL would end up in request logs. Without `handshake` the caller is treated as signed out and has no passcode, so a private match refuses it (`4403`).
  - `power` *(optional, Power)*: Picks among the caller's own seats, as in `GET /api/game`. It never shows another power's orders. Broadcasts mask foreign unadjudicated moves to default `HOLD`s, hide foreign issues and rebuild the turn preview from what the viewer may see (Fog of War).
- **Connection Handshake**:
  - Validates that `game_id` exists. If the game is missing, closes with code `4004`.
  - Accepts the socket, then reads the `auth` message when `handshake=1`.
  - For private campaigns, a caller who holds no seat must give the passcode in the `auth` message, checked in constant time; if it is missing or wrong, closes with code `4403`, and after too many wrong passcodes with `4429` (see the [passcode limit](../architecture/identity-and-auth.md#private-match-passcodes)).
  - A caller with no seat is a spectator: every `game_update` masks all unadjudicated orders, and only public press is pushed, with `power` `null`.
  - Immediately transmits the sanitized `game_update` payload tailored to the connected viewer's power.
- **Client Heartbeats & Refresh**:
  - Send `{"type": "ping"}` -> Server replies `{"type": "pong"}` to maintain Cloud Run & proxy connections.
  - Send `{"type": "refresh"}` -> Server re-checks `socket_has_access` (closing revoked sockets with `4403`), enforces a per-socket cooldown (`REFRESH_COOLDOWN_SECONDS = 1.0`, first refresh immediate; same cooldown on `/ws/lobby`), runs `tick_timer` (resolving a deadline that has passed), then resends the latest authoritative `game_update`. The client sends this when its countdown reaches zero; `ping` does not run the clock.
- **Close codes & limits** (`backend/security/ws_limits.py`, shared with `/ws/lobby`): `4004` (no such game), `4403` (passcode refused or access revoked mid-connection—kicked, host-banned on a private match, or deleted account) and `4429` (too many wrong passcodes) are permanent, and the client does not reconnect. `1013` means try again later (the database could not be read, or connection caps reached: `15` per IP collapsed to `/64` for IPv6, `900` global). `1008` closes a socket exceeding `30` inbound messages per `10 s`, and `1001` closes a socket idle for `90 s`.

```mermaid
sequenceDiagram
    participant C as Client (useDiplomacyWebSocket)
    participant W as /ws/games/{game_id}?handshake=1
    participant S as security (secrecy, passcode)
    participant M as ConnectionManager
    C->>W: open socket
    W->>W: game exists? else close 4004 (1013 if the database is down)
    W-->>C: accept
    C->>W: {"type":"auth","token":…,"passcode":…} (within 10 s)
    W->>S: verify token, find the caller's seat, check_passcode
    alt private match, no seat, bad passcode
        W-->>C: close 4403 (4429 past the limit)
    end
    W->>M: register socket with its viewer power (or none = spectator)
    W-->>C: game_update (sanitized for this viewer)
    loop while open
        C->>W: ping
        W-->>C: pong
        C->>W: refresh (countdown hit zero)
        W->>W: tick_timer (may resolve the phase)
        W-->>C: game_update
        M-->>C: game_update / press / press_read pushes, each built for this viewer
    end
```
- **Automatic Broadcast Triggers**:
  - Whenever an order is submitted or changed (`/api/order`, `/api/orders/batch`, `/api/orders/clear-all`).
  - Whenever a power finalizes or unfinalizes (`/api/finalize`, `/api/unfinalize`).
  - Whenever a turn is adjudicated (`/api/adjudicate`).
  - Whenever a scenario is reset (`/api/scenario`).
  - Whenever a player joins, releases a seat, is kicked/banned, or surrenders a sovereign power (`/api/games/{id}/join`, `/release-seat`, `/kick`, `/ban`, `/surrender`).
  - Whenever an administrator modifies game state (rollback, board edit, turn jump).

#### Server Broadcast (`WebSocketGameUpdate`):
```json
{
  "type": "game_update",
  "game_id": "saved_3f9a1c2e",
  "state": {
    "game_id": "saved_3f9a1c2e",
    "season": "Spring",
    "year": 1901,
    "phase": "Movement",
    "active_power": "FRANCE",
    "units": [...],
    "orders": {...},
    "ownership": {...},
    "finalized_powers": ["FRANCE"],
    "surrendered_powers": [],
    "issues": []
  },
  "summary": {
    "game_id": "saved_3f9a1c2e",
    "name": "Standard 1901 Theater",
    "status": "active",
    "participants": {...}
  }
}
```

---

### 20. `WS /ws/lobby`
Establishes a persistent WebSocket feed for the multiplayer match browser.

- **Connection Handshake**:
  - Immediately transmits a `lobby_update` payload containing the public matches (the same list as `GET /api/games`) and their live participant statuses (served from a short TTL cache on connects and `refresh`, invalidated on `broadcast_lobby()`). Every socket gets the same payload, so it never lists a private campaign, a sandbox or a draft; clients re-read `GET /api/games/mine` for their own.
  - Shares the same connection, message, and idle limits as `/ws/games/{game_id}` (`15` per IP / `/64` IPv6, `900` global → `1013`; `30` inbound messages per `10 s` → `1008`; `90 s` idle → `1001`).
- **Automatic Broadcast Triggers**:
  - Whenever any multiplayer game is created, joined, left, surrendered, or adjudicated.

#### Server Broadcast (`WebSocketLobbyUpdate`):
```json
{
  "type": "lobby_update",
  "games": [
    {
      "game_id": "mp_concert_104",
      "name": "Concert of Europe — Match #104",
      "status": "active",
      "season": "Spring",
      "year": 1901,
      "phase": "Movement",
      "participants": {...},
      "finalized_powers": ["GERMANY"]
    }
  ]
}
```

---

## Detailed Specifications: Client Telemetry

### `POST /api/client-errors`
Accepts a bounded, redacted client-side error report from React `ErrorBoundary`s or global `error` / `unhandledrejection` handlers and logs it as a structured `client_error` event via `backend/telemetry.py`.

- **Limits**:
  - Request body capped at `8192` bytes (`413 Content Too Large`).
  - Rate-limited per client IP address (`10` reports per `60s` sliding window, returning `429 Too Many Requests`).
- **Redaction**:
  - `route` is collapsed to a parameter-free route template (`/game/:game_id`, `/users/:username`, `/studio/:map_id`, `/_other`, etc.) with query strings and hashes stripped.
  - `message` (capped at `300` chars) and `component_stack` (capped at `1500` chars) have URL queries, UUIDs, game IDs, emails, and JWTs stripped. Any extra fields are ignored.

#### Request Body (`ClientErrorReport`):
```json
{
  "message": "Cannot read properties of undefined",
  "component_stack": "at GameMap...",
  "app_version": "abc1234",
  "route": "/game/:game_id",
  "source": "error_boundary"
}
```

#### Response (`202 Accepted`):
```json
{
  "status": "accepted"
}
```
