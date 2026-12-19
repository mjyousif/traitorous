# State Management & API Synchronization

The frontend architecture prioritizes server-authoritative truth, immediate reactive UI feedback, multiplayer lobby management, and risk-free hypothetical experimentation via Sandbox checkpointing.

## Contents

- [State Variables (`App.tsx`)](#state-variables-apptsx)
- [Display Preferences (`useDisplayPrefs`)](#display-preferences-usedisplayprefs)
- [Server Synchronization Loop](#server-synchronization-loop)
- [Lobby & Match Management Flow](#lobby--match-management-flow)
- [Game Links & Routing (`useGameRoute`)](#game-links--routing-usegameroute)
- [Hypothetical Mode & State Isolation](#hypothetical-mode--state-isolation)
- [Real-Time WebSocket Synchronization (`useDiplomacyWebSocket`)](#real-time-websocket-synchronization-usediplomacywebsocket)

---

## State Variables (`App.tsx`)

`App.tsx` is the one state coordinator. It owns almost no logic itself: it calls a chain of state hooks, each named for what it does (`useAppSync` bundles the live socket, turn alerts, sandbox exit and game-over modal; `useAdminMode` and `useAdminActions` the creator's admin modes), and hands their values to `AppHeader`, `LobbyView` or `GameWorkspace`, and `AppModals`. None of those three keeps game state.

```mermaid
flowchart TD
    Session["useGameSession: open game, seat, board, lobby list"] --> Sync["useGameSync: socket, first load, fallback poll"]
    Sandbox["useSandboxSession: Hypothetical Mode, scenario reset, save"] --> Sync
    Sync --> Exit["useSandboxExit: closes the private copy"]
    Match["useMatchActions: orders, finalize, resolve, clock"] --> Seat["useSeatActions: create, join, surrender, leave"]
    Seat --> Spectate["useSpectate: watch without a seat"]
    Spectate --> Exits["useBoardExits: ways off the board"]
    Exits --> Route["useGameRoute: address bar"]
```

### Concepts

| Concern | Where it lives | Principle |
| :--- | :--- | :--- |
| Open game, seat, board, lobby list | `useGameSession` | The board (`gameState`, `provinces`) is always the server's last answer. The seat (`lockedPower`) is what `resolvePlayerPower` turns into the player's power: the seat in multiplayer, `gameState.active_power` in a sandbox. `gamesList` holds the player's own games (`/api/games/mine`) followed by public matches, each game once. |
| Keeping it current | `useGameSync` | Owns the socket, the first load and the fallback poll. `useAppSync` calls it, then the turn alerts, `useSandboxExit` and the game-over modal. Its effects run in a fixed order relative to the other App effects (after display-prefs, layout-reset and turn-history, before `useSandboxExit`), so reordering the hook calls in App changes behavior. |
| Hypothetical Mode and scenario reset | `useSandboxSession` | `sandboxGameId` is the private server copy used inside a multiplayer match. Drafts, power switches, previews and hypothetical resolves go to `draftGameId`: `sandboxGameId` when set, else `activeGameId`. The real match's clock is held aside (`hypotheticalMatchTimer`) because the copy has none. |
| What a player does in a match | `useMatchActions` | Order edits, finalize (through the Sanity Check modal), unfinalize, resolve (guarded against a double click) and clock buttons. Each applies the server's reply through `applyServerState`. |
| Taking and leaving seats | `useSeatActions`, `useSpectate`, `useBoardExits` | Seat changes and every route off the board; the exits ask first while staged Edit Board changes exist. A spectator holds a match with `lockedPower` null and the client never sends a `power` for them. |
| Selection | `useSidebarSelection` | One `selectedUnitId` shared by map and sidebar, so a pick on either side lights the other. The hook records where the pick happened so the map does not float a unit menu over a unit whose card is already on screen. |
| Identity | `useAuthSession` | `authReady` turns true after the first saved-user read, so a game link can know the player's seat. Sign-in and sign-out are followed afterwards. |
| Runtime feature flags | `useFeatureFlags`, `lib/featureFlags.ts` | Fetches `GET /api/features` (`no-store`) once on mount, failing closed to `{ mapStudio: false }` until `ready` is true so Studio UI, `/studio` deep-links, and the lazy `MapStudioPage` chunk stay gated when disabled. |
| Layout | `useWorkspaceLayout`, `useCompactLayout` | Desktop rails collapse automatically on narrow screens (left below `1200px`, both below `960px`); phones have a bottom order sheet (`peek`/`half`/`full`) and a tools drawer, both reset when the game, view or layout changes. `isCompact` is written on the shell as `data-layout` for the `@layer compact` CSS. |
| Admin Direct-Edit | `useAdminMode`, `useAdminDirectEdit`, `useAdminActions` | Board edits are staged locally and committed atomically (`POST /api/admin/board-edit`, which answers `409` on a concurrent change). Leaving with staged edits asks first; admin audit entries must be acknowledged per participant. |
| Turn history | `useTurnHistory` | The resolved-phase list is refetched whenever the live turn changes (covers socket updates and rollbacks); a phase on show is re-found by season, year and phase, and the view returns to live if it is gone. It always reads `activeGameId`, never `sandboxGameId`. While a past turn is set the map is read-only and the orders panel is dimmed. |
| Match rules | `useMatchRulesValue`, `MatchRulesContext` (`hooks/useMatchRules.ts`) | What the open game's rules mean for the board, derived once in App and provided through context: the countries left out (`inactive`, read by `usePowersInPlay`), whether the start was custom (`customStart`, which hides the Openings button), and whether the turn is a Setup turn (`setupTurn`, which renames the phase box, the top bar's pill and the build list). Components read it with `useMatchRules()`. |
| Toast | `useToast` | A new message replaces the current one and gets its own 4.5 seconds; a tap, click, Enter or Space on the toast (`ui/Toast`, a button) closes it at once and cancels its timer. Desktop centres it at the bottom; the phone drops it from under the top bar (the bottom of a game belongs to the order sheet), or raises it from the bottom on a page with no top bar (the guest landing), so it never covers a page title (#713). |

State the workspace alone uses (`mapRef`, `zoomPercent`, `hoveredUnitId`) and the turn-selector helpers stay in App so they survive a trip to the lobby. Hover ignores touch pointers, since a finger has no hover and a tap would leave the highlight on. `GameMap` reports zoom at most once per frame so zooming does not re-render App on every event. Derived values such as the order panel's progress counts are recomputed on render and never stored.

### Press and suggestions live outside React

Press (chat) is the one piece of game data that is not App state. `lib/pressStore.ts` is a small store holding the messages of the match on screen for the player's seat, read marks, the countries picked as recipients, and whether the socket is up. The game socket pushes `press` messages into it, `usePressSync` (called by `GameWorkspace`) loads `GET /api/press`, catches up with `?after=` when the socket returns, and polls while it is down. Components read it with `useSyncExternalStore`, so the Press section, the collapsed rail and the phone button share it without props. Read marks are kept in `localStorage` per game and seat, for the 30 most recently used games only (`MAX_READ_MARK_GAMES` in `utils/pressHelpers.ts`); saving a game's marks drops the rest of the oldest games. It drops anything for another match or seat and is emptied when the player leaves the board. A spectator's store has `power` null: the public feed only.

The notification bell's unread count is held the same way (`lib/notificationStore.ts`): the signed-in account, `unreadCount` and `unreadGameIds`, emptied on sign-out. `useNotificationSync` (from `useAppSync`) fetches it on sign-in, focus and a slow poll, and marks the match on screen read; `useDiplomacyWebSocket` asks it to refresh on `notifications_changed` and `lobby_update`, spaced out so a burst is one request ([In-app Notifications](../features/notifications-and-sound.md#in-app-notifications)).

A suggestion is held the same way (`lib/suggestionStore.ts`): a draft being written, a message being viewed, or a Spring 1901 opening being previewed from the order panel, only one at a time. `useSuggestionBoard` turns it into the board the map draws (suggested orders, defaults elsewhere) and ends it when the turn resolves, the game is over, the screen is left, or the board is needed for Hypothetical Mode, Direct-Edit or a past turn. A draft never reaches the server until it is sent as press. Adopting a suggestion is one `POST /api/orders/batch` for the player's own units or build slots and turn. An opening preview is drawn in Hypothetical Mode and sandboxes too (mode `opening`); using it is the same batch, sent to the board being played (`draftGameId`) through the applier `useMatchActions` registers (`setOpeningApplier`).

---

## Display Preferences (`useDisplayPrefs`)

`hooks/useDisplayPrefs.ts` holds each player's choice of theme (`theme`, written on `<html>` as `data-theme`, see [Theme Packages](styling-and-themes.md#theme-packages)), piece style and marks, unit size (`unitSize`, a percentage clamped to `UNIT_SIZE`), spacing, the compact order buttons (symbols or letters), territory names (full or abbreviated, see [Territory Names](../features/territory-names.md)), which the hook also hands to the map pack store, so each map is drawn in the theme's look (see [Map Looks](../features/map-looks.md)), the map options (`smoothZoom`, handed to the map through `MapOptionsContext`, see [Map Options](../features/map-options.md)), and the match sounds: a master switch (`soundNotifications`), one switch per event (`soundEvents`: `dm`, `public`, `anon`, `turn`, `vote`, `admin`) and whether they play always (the default) or only in a background tab (`soundWhen`, see [Notifications & Sound](../features/notifications-and-sound.md)). It never touches game state or the FastAPI backend, because it only changes what that player sees.

| Situation | What happens |
| :--- | :--- |
| Page load | The copy in `localStorage` applies at once, so the wrong style never flashes. Anyone with none gets `DEFAULT_DISPLAY_PREFS`. |
| Changing a setting | Applies immediately, and only the changed settings are merged into `localStorage` (`writeStoredDisplayPrefs`), so a stale tab or older version can't overwrite the rest. Nothing goes to the account. |
| Another tab changes a setting | The `storage` event applies it here too. |
| Signing in, out or switching accounts | Nothing changes: the settings belong to the browser. |

Display settings used to be saved to the account as well; #724 removed writing them (because the two copies drifted: devices, tabs and app versions overwrote one another, and a device's copy was uploaded to whichever account signed in next), and #726 dropped the old `user_metadata.display_prefs` copy. See [Display Settings](../features/display-settings.md#how-choices-are-saved).

The player can edit `localStorage`, so everything read back goes through `sanitizeDisplayPrefs` before it reaches the map. It repairs each setting on its own, down to each sound switch, so one corrupted value never resets the rest; an old saved value with only `soundNotifications` keeps that choice as the master switch.

---

## Server Synchronization Loop

Every mutation action follows a predictable unidirectional data loop scoped by `activeGameId`:

```
User Click (e.g. Move Army)
         │
         ▼
GameMap.tsx or MacroSidebar.tsx
         │
         ▼
App.handleUpdateOrder(order)
         │
         ├──► HTTP POST /api/order?game_id={activeGameId}
         │      Payload: { order: Order, turn: "Spring 1901 Movement" }
         │
         ├──► HTTP 200 OK: Returns refreshed authoritative GameState
         │
         ▼
App.applyServerState(st)
         │
         ├──► setGameState(st)
         ├──► setSimulationResult(st.preview)
         └──► Triggers re-render of map arrows & diagnostics
```

---

## Lobby & Match Management Flow

1. **Viewing Matches (`GET /api/games`, `GET /api/games/mine`, `GET /api/games/browse`)**:
   - `useGameSession` keeps the lobby list: the player's own games from `/api/games/mine` (private campaigns and saved sandboxes included) merged with the public list from `/api/games` and the lobby socket.
   - **A player with games** gets the map-first homepage. `sortMyGames` (`utils/heroGame.ts`) orders their games: the ones waiting on their orders first (soonest clock deadline first, untimed ones after), then the ones waiting on others, finished campaigns, and saved sandboxes; ties go to a game that has resolved a turn, then to the most recently played. `pickHeroGame` takes the first that is not a sandbox for `lobby/FeaturedGameHero.tsx`, and the rest go to `lobby/OtherGamesStrip.tsx`. Both show the running phase clock (`deadlineLabel`, "Due in 5h") for a game that is waiting on someone; an untimed game shows none. Both draw `lobby/MiniMap.tsx` from the summary's `board`, which only `GET /api/games/mine` sends; a game with no `board` yet draws the bare map. Leave, Surrender and Delete sit behind the ⋯ menu (`lobby/GameActionsMenu.tsx`) and still open the surrender dialog.
   - **A guest, or a player with no games** (or only saved sandboxes), keeps the `LobbyHero` banner. `MyGamesSection` now holds only the guest's sign-in box and the no-games hint.
   - **Nothing is guessed before the data is in.** Until `authReady`, `LobbyView` shows neither the guest landing nor a lobby, only the page shell. Once signed in, it shows `lobby/LobbyPlaceholders.tsx` (boxes borrowed from the hero and the strip, so nothing jumps) until the player's own games have loaded. `useGameSession` records whose list it holds (`myGamesOwner`, the token's `sub`, set when a `/games/mine` read ends, even a failed one), and `App` compares it with `authUser.id`. A later refresh keeps the loaded layout. Showing the guest landing or the "no games" layout for a frame was the bug in #715.
   - The public games are the browser (`lobby/GameBrowser.tsx`). `lobby/hooks/useLobbyBrowse.ts` holds its filters (seats open, full or all; countries that must be free; a turn at, before or after a season and year) and its page, and asks `GET /api/games/browse` for that one page. Changing a filter goes back to page 1, an older reply never replaces a newer one, and a page emptied since the last look steps back to the new last page. The lobby list is its refresh signal: whenever the lobby socket or Refresh replaces it, the open page is asked for again, so a seat someone just took turns taken without a reload. The query and the row helpers are pure functions in `utils/lobbyBrowse.ts`.
   - Each row (`lobby/GameBrowserRow.tsx`) shows the name, turn, host and a strip of the seven seats, each `data-seat` `free`, `taken` or `mine`, with its buttons. A browse row carries no user ids, so the player's seat comes from their own games (`myPowerIn`): a game they are in offers **Resume**; otherwise **Watch** opens it without a seat (signed out too) and **Join** opens the row into the seats, where a seat is claimed. A guest's claim opens the sign-in prompt. Public games never have a passcode, so the browser never asks for one; private games are joined, or watched with **Watch without a seat**, from **Join with code**.
2. **Creating a Match (`POST /api/games`)**:
   - Users create custom rooms or isolated sandboxes.
   - The lobby's **Host game** button (`lobby/LobbyActionRow.tsx`) opens the new game page at `/new` (`openNewGame` in `useSearchAndProfile`, which asks first about staged Edit Board changes). The profile's *Invite to game* and Map Studio's *Host Match with This Map* open it too, Studio with its map picked (`newGameMapId`). The page (`components/newGame/NewGamePage.tsx`) keeps its draft in `newGame/hooks/useNewGameDraft.ts` and creates the game through `useSeatActions.handleCreateMultiplayerGame`, which posts the draft (`createGameBody`, `utils/newGameDraft.ts`) and throws with the server's reason when it is refused, so the page can show it. The host then lands in the game's waiting room, public or private.
   - **The waiting room.** A match whose summary is `pregame` (`isWaitingRoom`, `hooks/useWaitingRoom.ts`) draws `components/waitingRoom/WaitingRoomView.tsx` in place of `GameWorkspace` (`AppContent`), and the top bar drops its in-game controls (`inWaitingRoom`). Seats change through the usual join and leave calls; the game socket's per-viewer summary keeps the page current, and the status turning `active` swaps in the board for everyone. `useWaitingRoom` holds the host's Start and Remove calls and notices a player's own seat vanishing while they had no leave in flight, which means the host removed them: it shows a notice and forgets their seat. The host is the seat the summary names in `host_power`. See [New Game Page, Waiting Room & Game Options](../features/new-game.md#waiting-room).
   - **Join with code** opens its form in a dialog (`lobby/LobbyFormDialog.tsx`: closes on Escape, the ✕ or a click outside). `LobbyView` holds only whether it is open. The fields and submit handler live in `lobby/hooks/useJoinWithCodeForm.ts`, so what was typed survives closing the dialog, and an old error is cleared when it opens again. The dialog closes itself once the seat is claimed, or when a guest is sent to sign in.
3. **Joining & Claiming Seats (`POST /api/games/{id}/join`)**:
   - Claims an available Great Power for the user, setting `lockedPower` so moves cannot be submitted for rival nations.
   - Joining never changes what other players see: the server leaves the shared game's `active_power` alone in multiplayer.
4. **Surrender & Civil Disorder (`POST /api/games/{id}/surrender`)**:
   - When a player concedes, the power enters Civil Disorder, its seat is freed, any ephemeral `sbx_*` branch is evicted, and `lockedPower` becomes `null` (transitioning to spectator view if watching, or back to lobby).
5. **Release Seat / Hide / Delete**:
   - `POST /api/games/{id}/release-seat` frees a waiting-room seat before Start; `POST /api/games/{id}/hide` hides a finished match from My Games; `DELETE /api/games/{id}` deletes a saved sandbox.
6. **Watching (`useSpectate`)**:
   - Opens a match with `viewMode` `multiplayer` and `lockedPower` null. `isSpectating` is that state, and while it holds the client never sends a `power` (`fetchGame`, the fallback poll, the socket and press): without a token, a named `power` would claim a seat taken without an account.
   - The map takes no clicks (`readOnly`), Hypothetical Mode is hidden (it needs a seat), and press is the public box alone (`pressStore` with `power` null, which the socket's `power: null` pushes land in). Leaving does not remember the match as the previous game, since there is no seat to return to.

## Game Links & Routing (`useGameRoute`)

There is no router library: the address bar is kept by `hooks/useGameRoute.ts` (the request flow and Back/Forward are drawn in [Service Interactions § E](../architecture/service-interactions.md#e-game-links--spa-routing-gameid)), and the pure pieces (`parseGameRoute`, `isLinkableGameId`, `urlFor`, `gameLink`) are in `utils/gameRoute.ts`.

- **Addresses.** A multiplayer match is at `/game/<id>` and everything else is `/`. Only `mp_` ids are linkable: a `solo_`, `saved_` or `sbx_` sandbox belongs to one player (`saved_sandbox_guard`), so a link to any of them opens the lobby. A sandbox is at `/`, so a reload opens the lobby and the player reopens it from their games. Until a game is open `activeGameId` is `''`, and nothing loads a board the player did not open.
- **Opening a link** (on load, once `authReady`, and on Forward/Back to a game) reads `GET /api/games/{id}` through `apiFetch`, so the player's token goes with it: a summary keeps only the caller's own account id, and a private match the caller cannot view comes back redacted (no players, `has_passcode` set):
  - a player who holds a seat there (`myPowerIn`) is taken into it through `handleJoinOrEnterMultiplayerGame`;
  - otherwise, a private match (`has_passcode`) whose passcode was not typed this visit opens the lobby's **Join with code** dialog with the Game ID filled in (`passcodeRequest`, which `LobbyView` turns into `join.prefill(id)` and the open dialog);
  - otherwise the match is watched (`watchGame`);
  - a `404` (or any other refusal) shows the lobby and a toast.
- **Keeping the address in step.** Each change of `viewMode` or `activeGameId` is a `pushState`, so Back goes from a match to the lobby. The first write after a load is a `replaceState`, so Back never lands on the page that was just replaced. While a link or a Back/Forward is being followed the address is left alone, and written once the screen has settled. The address never holds a passcode; a private match's link asks for it.
- **Back and Forward** (`popstate`): to `/`, the board is left through `handleBackToLobby`, which keeps the seat; if the player chooses to keep staged Edit Board changes, the game's address is pushed back. To `/game/<id>`, another board is left through the lobby first (closing its private sandbox), then the link is opened as above.
- **The Statistics page.** `/stats` (`{ kind: 'stats' }`) opens the public Statistics page (`viewMode` `'stats'`, `GlobalStatsView`) for anyone, signed in or not. It is reached from **Statistics** in the account menu (`onOpenStats` → `openStats` in `useSearchAndProfile`), and Back/Forward to `/stats` opens it again. It listens on the lobby socket like the other off-board pages. See [Global Statistics](../features/game-stats.md).
- **The new game page.** `/new` (`{ kind: 'newGame' }`) opens `NewGamePage` (`viewMode` `'newGame'`, a lazy chunk) for anyone; a guest fills it in and is asked to sign in at Create. Back/Forward to `/new` opens it through `openNewGame`. It listens on the lobby socket like the other off-board pages. Its draft is kept in `sessionStorage` (`traitorous_new_game_draft`, never the passcode), so a sign-in that reloads the page finds it again, and the last created game's settings in `localStorage` (`traitorous_last_game_settings`, never the name or passcode); both are sanitized when read back.
- **The privacy policy.** `/privacy` (`{ kind: 'privacy' }`) opens `PrivacyPolicyPage` (`viewMode` `'privacy'`) for anyone. The sign-in modal and the account menu link it in a new tab, so a board is never left to read it; Back/Forward to `/privacy` opens it through `openPrivacy`. See [Privacy Policy Page](../features/privacy-policy.md).
- **The Terms of Service.** `/terms` (`{ kind: 'terms' }`) opens `TermsOfServicePage` (`viewMode` `'terms'`) the same way, through `openTerms`. It reads the registered DMCA agent from the feature flags (`copyrightAgent`). See [Terms of Service & Copyright Takedowns](../features/terms-of-service.md).
- **Feature-gated `/studio` routes.** `/studio` and `/studio/:mapId` start in `'lobby'` (`initialViewMode`) while `followingRef` holds the URL and `resolvingStudioRoute` displays `LoadingScreen` until `useFeatureFlags` resolves. `useGameSync` skips the lobby's `/api/games`, `/api/games/mine`, and `/api/game` fetches while on `/studio` (fetching them lazily only if the user leaves Studio). When `mapStudioEnabled` is `true`, `useGameRoute` and `useStudioNavigation` call `preloadStudio()` (`lib/studioPreload.ts`) to download the lazy `MapStudioPage` chunk and `GET /api/studio/maps` in parallel, and `useStudioDocument` consumes the in-flight response. When `false` (on initial load or `popstate`), `useGameRoute` redirects to `/` with a toast and the Studio bundle is never fetched (see [Runtime Feature Flags](../architecture/feature-flags.md)).
- **Copy game link.** The top-bar `GameSettingsMenu` (desktop and phone) has **Copy game link** in a multiplayer match, for players and spectators alike, and the waiting room's invite card (`waitingRoom/InviteCard.tsx`) shows the link, with a private game's passcode beside it for a player who knows it. Both copy `location.origin + '/game/' + id` through `hooks/useCopyFeedback.ts`, which `LobbyView` also uses for its Copy buttons. It copies with `utils/clipboard.ts` (`navigator.clipboard`, else the legacy `execCommand`, which still works over plain http) and shows "Copied" only when the copy worked; otherwise the button says "Copy failed". `VersionBadge` uses the same helper.
- **Serving the path.** The Vite dev server answers any path with `index.html`, and in production `backend/main.py`'s `serve_spa` does the same for every path that is not a file, `/api/`, `/ws/` or the API docs. Built assets are linked as `/assets/...` (Vite's `base` is unset), so they load from `/game/<id>` too.

---

## Hypothetical Mode & State Isolation

When a user enables **Hypothetical Mode** (the `Eye` button `btn-toggle-sandbox` in the order panel's header, to the right of Openings):

1. **Entering Hypothetical Mode (`handleToggleSandboxMode`)**:
   - Captures `sandboxOriginTurn` from the live board's `turnLabel(gameState)` before applying the sandbox state.
   - Dispatches `POST /api/sandbox/enter?game_id={activeGameId}`.
   - In a multiplayer match the backend returns (or resumes, if on the same live turn) an ephemeral private copy (`sbx_`) stored in `sandboxGameId`. Elsewhere it checkpoints the real board (`SANDBOX_CHECKPOINTS[game_id]`) and resumes any same-turn `SANDBOX_BRANCHES[game_id]`.
   - The right sidebar becomes `HypotheticalSidebar` and the top bar's `TurnChronicle` turns green.
2. **Multi-Power Operations, Move Visibility & Stepping Turns**:
   - `HypotheticalSidebar` lists every power's units in one list, grouped by nation, so there is no power to switch to: an order for any unit posts to `draftGameId` (allowed in multiplayer when `sandboxMode` is true via `resolvePlayerPower(..., sandboxMode)`). The same sidebar is used on every solo and saved sandbox board.
   - The map draws every power's orders (`showAllMoves` in `GameWorkspace` is on for any sandbox board and in Hypothetical Mode).
   - `Resolve Phase` (`handleAdjudicateTurn`) adjudicates `draftGameId` when `sandboxMode` is true, advancing the ephemeral branch across turns without touching the live match. The stepped turns join the turn selector (`useTurnHistory` reads `/api/history` for both the real match and `sandboxGameId`, and lists the hypothetical ones under a green "Hypothetical" divider above "Match History").
   - The outcome overlay is on while in Hypothetical Mode, so the map shows how all hypothetical forces interact.
3. **Exiting Hypothetical Mode & Live Turn Advancement**:
   - Dispatches `POST /api/sandbox/exit?game_id={draftGameId}`.
   - The backend restores the real match or pre-sandbox checkpoint and real orders without mutating real game state (never carrying hypothetical orders back to the live match).
   - The ephemeral branch (`sbx_` or `SANDBOX_BRANCHES`) persists across exit/re-enter for the duration of the live turn and is erased when the real turn ends (resolution, admin rollback/set-turn/board-edit, scenario load/seed).
   - While `sandboxGameId` is set, if `useGameSync` receives a WebSocket update or poll response whose `turnLabel` differs from `sandboxOriginTurn`, it automatically exits Hypothetical Mode, clears `sandboxGameId` / `sandboxOriginTurn`, applies the live board, and notifies the player with a toast.
4. **Saving the branch**: the sidebar's Save icon opens `SaveSandboxModal`, and `POST /api/games/save-sandbox?game_id={sbx_id}` keeps the board with the real match's history followed by the hypothetical phases.

`useSandboxSession` still has `handleClearForeignPreMoves` (`POST /api/sandbox/clear-foreign`), but no control calls it since the Hypothetical tools left the left sidebar.

While `sandboxGameId` is set, the board shows the ephemeral private copy and is kept apart from the real match:

- WebSocket updates (and fallback polling when disconnected) for the match update `activeGameSummary` and `hypotheticalMatchTimer`. The clock continues to run via WebSocket heartbeats or fallback polling.
- Finalize, Unlock, Surrender and the Admin Console are refused with a toast (`requireRealBoard`), because they act on the real match and the player would be looking at a hypothetical board.
- Leaving the match view by any route closes Hypothetical Mode through the effect in `useSandboxExit`, which watches `viewMode`.

### Opening & Saving a Sandbox

`useSandboxSession` opens `SaveSandboxModal` in two ways, and `handleSaveSandboxToAccount` sends the chosen name:

1. **New Sandbox from the lobby** (`handleOpenNewSandboxModal`): a guest gets the sign-up prompt. Otherwise it sends `POST /api/games/new-sandbox`, so the server builds a fresh Spring 1901 board as a new `saved_` sandbox, and the app switches `activeGameId` and `activeGameSummary` to it, sets `viewMode` to `'sandbox'` and loads it.
2. **Save Sandbox from a board** (`handleOpenSaveSandboxModal`) sends `POST /api/games/save-sandbox?game_id=<source>`: the source is the draft being played in Hypothetical Mode or a sandbox (`draftGameId`), else the player's last hypothetical branch for this game and turn when they choose to include it (cleared on game switch and sign-out), else the board itself. The server promotes a draft (`is_draft: true`) in place and copies anything else, as the caller may see it.

Either way the lobby list is refetched, so the new sandbox shows in the player's games. The frontend no longer calls `POST /api/games/solo-sandbox` or keeps a draft id in `localStorage`; Studio playtest is the only path that opens a draft `solo_` sandbox.

---

## Real-Time WebSocket Synchronization (`useDiplomacyWebSocket`)

To guarantee seamless multiplayer coordination, the frontend maintains a persistent WebSocket connection via the custom hook `useDiplomacyWebSocket`, which `useGameSync` calls with its two handlers:

```
                           CLIENT BROWSER (useGameSync)
                                      │
            ┌─────────────────────────┴─────────────────────────┐
            │ viewMode === 'lobby'                              │ viewMode !== 'lobby'
            ▼                                                   ▼
     ws://.../ws/lobby                                   ws://.../ws/games/{activeGameId}
            │                                                   │
            ▼                                                   ▼
  handleWsLobbyUpdate                                  handleWsGameUpdate
  - Update gamesList (public part)                     - Update gameState
  - Re-read /api/games/mine
  - Update participant counts                          - Update activeGameSummary
                                                       - Trigger phase-advance toast
```

### Key Capabilities:
1. **Live Room State Synchronization**:
   - Order submissions, finalizations, adjudications, and admin overrides by other players are immediately pushed to all connected clients without page reloads.
2. **Phase Advance Alerts**:
   - Automatically detects when `season`, `year`, or `phase` transitions occur and triggers a persistent toast announcement to notify the commander.
3. **Connection Resilience**:
   - Sends a `{ type: 'ping' }` heartbeat every 25 seconds to keep proxies and serverless Cloud Run instances active. Each socket owns its heartbeat, and a late close event from a replaced socket is ignored.
   - Reconnects after an unexpected drop using exponential backoff with equal jitter (1s base delay, `[500ms, 1s]` on the first retry, capped at 30s, and reset on `onopen`) to avoid synchronized reconnect bursts. It stops for good on `4004` (game deleted), `4403` (passcode missing/wrong, or access revoked mid-connection—kicked, host-banned on a private match, or deleted account) and `4429` (too many wrong passcodes), because a retry cannot fix them (`shouldReconnect`). The fallback HTTP poll then takes over.
   - Game sockets ask for the auth handshake (`?handshake=1`) and send `{ type: 'auth', token }` as their first message, with the token from `getAuthHeaders`. The server works out the player's seat from it, so it shows them their own orders and lets a seated player into a private match without the passcode. The socket reconnects when the player signs in or out (`authKey`). Signing out or deleting an account (`useBoardExits`) calls `resetSession` (clearing `matchPasscodes`, active board/seat state, and bumping `boardRequestSeq`), calls `clearSandbox`, and exits off-lobby views back to `'lobby'`.
   - The passcode a player types when joining or watching a private match is kept in `matchPasscodes` for this visit only and sent in the socket's first `auth` message (never its URL), `fetchGame` and the fallback poll (`X-Passcode`), for anyone not yet seated.
   - When the turn clock reaches zero, `PhaseTimerWidget` calls `onExpire`, and the app sends `{ type: 'refresh' }` (throttled server-side to `REFRESH_COOLDOWN_SECONDS = 1.0` per socket on both game and lobby sockets). Only `refresh` makes the server run the clock; `ping` just keeps the connection open. Without a socket, the fallback poll runs the clock within 4 seconds. The countdown keeps `onExpire` in a ref, so a new callback never restarts it from an old server value.
4. **Requests and stale replies**:
   - Every call that acts on a game sends the player's token, through `authedFetch` (`lib/supabase.ts`) or `getAuthHeaders`. `authedFetch` attaches `Authorization` **only** to same-origin URLs (`isSameOriginUrl`), omitting it on cross-origin and protocol-relative (`//...`) URLs. The server finds the player's seat and their saved sandboxes from it, so a call sent without it is treated as a stranger's.
   - `handleAdjudicateTurn` (in `useMatchActions`) ignores a click while a resolve is in flight and sends the turn it means (`?turn=`), so a double-click resolves one phase.
   - `fetchGame` (in `useGameSession`) and joining a match bump `boardRequestSeq`. A `GET /api/game` reply that comes back after a newer request is dropped, so a slow load cannot replace a match the player has just joined.
   - `applyServerState` (`useGameSession`), `handleWsGameUpdate`, and fallback polling (`fetchLiveGameState` in `useGameSync`, called via `fetchLiveGameStateRef`) guard against out-of-order updates using `isStaleServerState` (`state_revision`), skipping stale `simulationResult` and `activeGameSummary` updates. Phase-advance toasts fire outside the `setGameState` updater (StrictMode-safe).
