# Lobby Browse, Filtering & Featured Games

The lobby lets players discover public matches, resume their own active campaigns, host new games, or join a private campaign by room code and passcode. It separates a signed-in player's personal games ("My Games" + Featured Hero) from the public game browser, while keeping private games, sandboxes, and drafts out of public listings.

## Contents

- [Public Browser vs. Personal Games](#public-browser-vs-personal-games)
- [Featured Game Hero & Urgency Sorting](#featured-game-hero--urgency-sorting)
- [Filtering, Sorting & Paging](#filtering-sorting--paging)
- [Mini-Map Previews & Joining Seats](#mini-map-previews--joining-seats)
- [Invariants](#invariants)
- [Related Docs](#related-docs)

---

## Public Browser vs. Personal Games

Two separate endpoints power the lobby ([`backend/api/lobby.py`](../../backend/api/lobby.py), [`backend/storage/lobby.py`](../../backend/storage/lobby.py)):

- **Public browser (`GET /api/games/browse`)**: Returns paged, filtered `LobbyGameRow` entries for **public, non-sandbox, non-draft, non-completed** matches. No authentication is required to browse public listings.
- **My Games (`GET /api/games/mine`)**: Requires authentication (`401` for guests) and returns every game where the signed-in user holds a seat or is the creator—including private campaigns, completed games, and saved sandboxes—except finished games they chose to leave (their seat is stamped `hidden_at` and stays in their history).

```mermaid
flowchart LR
    Lobby["LobbyView"] -->|"Signed in"| Mine["GET /api/games/mine"]
    Lobby -->|"All visitors"| Browse["GET /api/games/browse?seats=...&page=..."]
    Mine --> Hero["FeaturedGameHero (highest urgency) + OtherGamesStrip"]
    Browse --> Browser["GameBrowser (filters, seat strip, pager)"]
```

---

## Featured Game Hero & Urgency Sorting

When a signed-in player has games in `My Games`, the lobby surfaces one **Featured Game Hero** at the top ([`frontend/src/utils/heroGame.ts`](../../frontend/src/utils/heroGame.ts)) and places the rest in a secondary strip:

- **Urgency tiers**: Games are classified into `'your-move'` (any non-sandbox, non-completed game where the player holds a non-surrendered, non-finalized seat), `'waiting'` (already finalized or surrendered), `'finished'` (completed), and `'sandbox'` (saved sandbox). `pickHeroGame()` skips saved sandboxes when selecting the Featured Hero. A match still in its [waiting room](new-game.md#waiting-room) (`pregame`) is `'waiting'`: nobody orders yet. It reads *Not started* in browse rows and the strip, *Ready to start* in the hero for a host whose Start is unlocked, and its button reads *Open waiting room*. In a game whose countries are [drawn at Start](new-game.md#random-draw) (`LobbyGameRow.draw_pending`), a browse row shows *n of N signed up* in place of its seats and offers *Sign up*, the country filter leaves it out, and the player's own cards say *Signed up* instead of naming a country.
- **Tie-breaking**: Within `'your-move'`, games with the earliest running deadline come first; otherwise started matches (`last_moved_at` set) precede unstarted lobbies, then games sort by most recent update.
- **Hero action**: The hero card renders a live `MiniMap` preview, deadline/finalization summary, and a direct Resume action, while Leave remains tucked inside a secondary actions menu.

---

## Filtering, Sorting & Paging

The public browser supports server-side filtering and paging (`page_size` default `10`, max `50`):

- **Seat availability (`seats`)**: `'open'` (default—at least one unclaimed seat and not completed), `'full'`, or `'all'`.
- **Open countries (`countries`)**: Comma-separated list of Great Powers; matches games where **every** listed power is still unclaimed.
- **Turn filter (`turn_op`, `season`, `year`)**: Filter `'at'`, `'before'`, or `'after'` a given year (and optional season: `Spring`, `Fall`, `Winter`).
- **Sorting**: Open games and more recently updated games surface first, with consistent pagination metadata (`total`, `page`, `page_size`).

---

## Mini-Map Previews & Joining Seats

Each `MultiplayerGameSummary` returned by `GET /api/games/mine` carries a compact `BoardPreview` (`board`: province ownership + non-dislodged units) maintained by `sync_summary()`. This lets `MiniMap.tsx` render an accurate map thumbnail in the Featured Hero and Other Games strip without fetching full `GameState` payloads (`LobbyGameRow` in the public browser omits `board`).

Each public browser row shows a seat strip with one flag per power (`mine`, `free`, or `taken`), and expanding a joinable row opens claim buttons so a player can claim an open seat directly from the browser. Private campaigns are never listed here; players join them via the "Join with code" dialog and supply the room passcode (`403` on wrong passcode, with rate limiting on repeated guesses).

---

## Invariants

- **Privacy of listings**: Private matches (`is_private`), drafts (`is_draft`), sandboxes (`is_sandbox`), and completed games never appear in `GET /api/games/browse`.
- **Actionable "Your move" urgency**: `MultiplayerGameSummary.required_powers` (computed from `get_required_finalizing_powers`) drives the lobby's `"Your move"` badge, hero sorting, and `"N of M finalized"` progress, so phases where a seated player has nothing to order (equilibrium Winter Adjustments or Retreats with no dislodged unit) show `"Waiting on others"` instead.
- **No guessed layout on load**: A fresh load never shows a signed-in player the sign-in page or the no-games banner before their session and own games have loaded; placeholders the size of the hero and strip stand in until then ([state management](../frontend/state-management.md#lobby--match-management-flow)).
- **No PII in public rows**: Public rows expose only display names (never email addresses or raw user IDs of other players).

---

## Related Docs

- [Identity & Authentication](../architecture/identity-and-auth.md)
- [Secrecy & Authorization](../architecture/secrecy-and-authorization.md)
- [REST API Reference](../backend/api-reference.md)
