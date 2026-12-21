# Features

Each page in this folder describes one thing a player can see or do in Traitorous: how it behaves, how the pieces across the backend and frontend work together, and the rules that keep it safe. They explain systems, not files. For the code layout, start from [AGENTS.md](../../AGENTS.md) or the [backend](../backend/README.md) and [frontend](../frontend/README.md) overviews.

## Contents

- [The Site at a Glance](#the-site-at-a-glance)
- [A Match from Start to Finish](#a-match-from-start-to-finish)
- [Hosting, Finding & Joining Games](#hosting-finding--joining-games)
- [Playing a Match](#playing-a-match)
- [After the Game](#after-the-game)
- [Players & Accounts](#players--accounts)
- [What Each Player Sees](#what-each-player-sees)
- [Legal Pages](#legal-pages)
- [Writing a Feature Page](#writing-a-feature-page)

---

## The Site at a Glance

Everything starts at the lobby. From there a player hosts or joins a match, opens a sandbox, looks up a game or a player, or reads the public pages. The top bar's Display Settings change only that player's view, and the account menu holds the Statistics page and their account. A match itself is drawn in [the next chart](#a-match-from-start-to-finish).

```mermaid
flowchart LR
    Lobby["Lobby /<br/>lobby-browse-and-filtering.md"]
    Lobby -->|"Host · Join · Resume"| Match[["A match /game/{id}<br/>see the next chart"]]
    Lobby -->|"Watch"| Watch["Spectating<br/>spectating.md"]
    Watch -->|"Claim a seat"| Match
    Lobby -->|"New Sandbox"| Sandbox["Sandbox<br/>sandbox-and-hypothetical-mode.md"]
    Match -->|"Save Sandbox"| Sandbox
    Lobby -->|"Cmd+K"| Search["Search & profiles<br/>/profile · /users/{name}<br/>search-and-profiles.md"]
    Search --> Match
    Lobby --> Menu["Account menu"]
    Menu --> Stats["/stats<br/>game-stats.md"]
    Lobby -->|"Top bar"| Display["Display Settings<br/>display-settings.md · themes.md<br/>map-looks.md · map-options.md · territory-names.md"]
    Menu --> Account["Account Settings<br/>sign-in-and-account-settings.md<br/>account-deletion.md"]
    Lobby --> Legal["/privacy · /terms<br/>privacy-policy.md · terms-of-service.md"]
    Lobby -.->|"ENABLE_MAP_STUDIO"| Studio["Map Studio /studio<br/>../guides/custom-maps.md"]
    Studio -.->|"Playtest"| Sandbox
```

## A Match from Start to Finish

The pages follow a match's life. A host creates it, players find and join it, they play turns under a clock while talking in press, and a finished game feeds the statistics. Sandboxes, spectating and the host's controls sit beside the main path.

```mermaid
flowchart LR
    New["New game page<br/>new-game.md"] --> Room["Waiting room<br/>new-game.md"]
    Lobby["Lobby & browser<br/>lobby-browse-and-filtering.md"] --> Room
    Room -->|"Host presses Start"| Play["Turns<br/>orders-and-finalizing.md · turn-clock.md<br/>press-and-diplomacy.md · openings.md"]
    Play --> Over["Game over & history<br/>game-over-and-history.md"]
    Over --> Ledger["War Ledger<br/>campaign-stats-and-awards.md"]
    Over --> Global["/stats<br/>game-stats.md"]
    Play -.-> Hypo["Hypothetical Mode<br/>sandbox-and-hypothetical-mode.md"]
    Play -.-> Admin["Host controls<br/>admin-and-creator-controls.md"]
    Play -.-> Surrender["Surrender & leaving<br/>surrender-and-civil-disorder.md"]
    Lobby -.-> Watch["Spectating<br/>spectating.md"]
```

## Hosting, Finding & Joining Games

- [New Game Page, Waiting Room & Game Options](new-game.md): Hosting at `/new`, the waiting room until Start, game options (`GameRules`) and how to add one.
- [Lobby Browse, Filtering & Featured Games](lobby-browse-and-filtering.md): The public game browser, My Games, the featured game and joining with a code.
- [Spectating](spectating.md): Watching a match without a seat, and claiming a free one.

## Playing a Match

- [Giving & Finalizing Orders](orders-and-finalizing.md): Ordering on the map and the order panel, warnings, Finalize and when a turn resolves by itself.
- [Turn Clock (Phase Timer)](turn-clock.md): Live and long-term paces, votes, extensions, pauses and how deadlines resolve without a background job.
- [Press & Diplomacy](press-and-diplomacy.md): Public and private threads, anonymous messages, move suggestions and unread state.
- [Spring 1901 Openings](openings.md): Book openings on the first turn, previewed on the map and usable as orders.
- [Sandbox & Hypothetical Mode](sandbox-and-hypothetical-mode.md): Solo and saved sandboxes, and the private `sbx_` copy of a live match.
- [Admin & Creator Controls](admin-and-creator-controls.md): Rollback, set-turn, board edits, the clock overrides and the audit log players acknowledge.
- [Notifications & Sound Effects](notifications-and-sound.md): The tab title, the chime for each kind of match event, turn emails, and the notification bell.
- [Surrender, Leaving & Civil Disorder](surrender-and-civil-disorder.md): Giving up or leaving a country, what its units do in Civil Disorder, and who can bring it back.

## After the Game

- [Game Over & Turn History](game-over-and-history.md): Victory, surrender, the turn selector and past-turn boards.
- [Campaign Statistics & War Ledger](campaign-stats-and-awards.md): A finished game's metrics, supply centre timeline, support matrix and awards.
- [Global Statistics Page](game-stats.md): The public `/stats` page across every finished match.

## Players & Accounts

- [Global Search & User Profiles](search-and-profiles.md): `Cmd+K` search over games and players, and profile pages with career stats.
- [Sign-In & Account Settings](sign-in-and-account-settings.md): The ways to sign in, usernames, portraits, passkeys and the Account Settings page.
- [Account Deletion](account-deletion.md): What deleting an account does to seats, games, sandboxes, logs and statistics.

## What Each Player Sees

These preferences change only one player's view. They never enter `GameState` or reach the server's game logic.

- [Display Settings](display-settings.md): The whole Display Settings dialog and how choices are saved.
- [Interface Themes](themes.md): Default, Frutiger Aero and 1901 for the app around the map.
- [Map Looks](map-looks.md): A map's art and colours, chosen by the player's theme.
- [Map Options](map-options.md): The panel under Fit Map, starting with Smooth zoom.
- [Territory Names](territory-names.md): Full names or three-letter codes on the map, orders and press.

## Legal Pages

- [Privacy Policy Page](privacy-policy.md): The public `/privacy` page and the rule that it changes with what the app stores.
- [Terms of Service & Copyright Takedowns](terms-of-service.md): The public `/terms` page, DMCA takedowns and why hosted Studio takes no art uploads.

## Writing a Feature Page

- Add a page here when a user-facing feature is added, and update its page when the feature changes (see `.agents/skills/verify-change/SKILL.md` §3 and [AGENTS.md](../../AGENTS.md)).
- Open with a short paragraph on what the player sees, then a `## Contents` list linking every `##` section.
- Describe the system: how the request, the server's checks, storage and the client fit together, with a Mermaid diagram where it helps. Don't list files or helpers one by one.
- State the rules that must not break (secrecy, authorization, persistence) and link the matching page in [architecture/](../architecture/) instead of repeating it.
- List the new page in the right section above, and in [docs/README.md](../README.md) (its folder tree and section 2).
