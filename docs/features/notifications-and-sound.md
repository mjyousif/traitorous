# Notifications & Sound Effects

Traitorous tells players what is happening in their match without them looking: the browser tab title shows when their orders or a clock vote are due, and a short synthesized chime plays for each kind of match event, each one different enough to tell apart by ear. Away from the app, players of long matches get an email when a turn resolves and they have orders to give, and every signed-in player has a notification bell in the top bar listing the matches that need them.

## Contents

- [Attention Detection (`computeTurnAttention`)](#attention-detection-computeturnattention)
- [Browser Tab Title Indicators](#browser-tab-title-indicators)
- [Sound Events](#sound-events)
- [How a Sound Is Decided](#how-a-sound-is-decided)
- [User Controls & Browser Autoplay Rules](#user-controls--browser-autoplay-rules)
- [Turn Emails](#turn-emails)
- [In-app Notifications](#in-app-notifications)
- [One Stream, Several Channels (planned, #830)](#one-stream-several-channels-planned-830)
- [Invariants](#invariants)
- [Related Docs](#related-docs)

---

## Attention Detection (`computeTurnAttention`)

The `useTurnNotifications` hook ([`frontend/src/hooks/useTurnNotifications.ts`](../../frontend/src/hooks/useTurnNotifications.ts)) evaluates whether the local player currently owes an action in an active (non-completed) multiplayer match:

- **`needsVote`**: True when the effective match timer (including `hypotheticalMatchTimer` while inspecting Hypothetical Mode) is in the `'voting'` stage, includes the player's `lockedPower`, and `lockedPower` has not yet cast a vote.
- **`needsMove`**: True when not in a private hypothetical sandbox, the player's `lockedPower` is required to act in the current phase (`getRequiredPowers()`), and `lockedPower` is not in `finalized_powers`.

In the lobby, in solo sandboxes, or once a game has a `winner`, both flags are `false`.

---

## Browser Tab Title Indicators

`formatDocumentTitle()` updates `document.title` whenever the board phase or attention state changes (and restores the default title on unmount or in the lobby):

- Needs move & vote: `● Your Move & Vote — <Turn> · Traitorous`
- Needs move only: `● Your Move — <Turn> · Traitorous`
- Needs vote only: `● Vote Needed — <Turn> · Traitorous`
- Waiting / spectator: `<Turn> · Traitorous`

---

## Sound Events

Every chime is synthesized in [`frontend/src/utils/soundEffects.ts`](../../frontend/src/utils/soundEffects.ts) (`CHIMES`), quiet, and shorter than 400 ms. There are no audio files.

| Event (setting) | Chime kind | When it plays | Sound |
| :--- | :--- | :--- | :--- |
| Private message (`dm`) | `dm` | A signed message arrives in a private thread the player is in | Two quick high taps (C6, C6) |
| Public message (`public`) | `public` | A signed message arrives in the public box | One soft bell (A5) |
| Anonymous message (`anon`) | `anon` | An unsigned message arrives, public or in a group thread | Low falling half step, triangle wave |
| New turn (`turn`) | `move` | The phase resolves and the player's orders are due in the new one | Rising C major triad, the loudest chime |
| New turn (`turn`) | `turn` | The phase resolves and the player owes nothing | Soft major third (C5 → E5) |
| Clock vote (`vote`) | `vote` | A phase-length vote opens that the player takes part in | Perfect fourth (G4 → C5) |
| Host action (`admin`) | `admin` | A new `admin_log` entry the player has not acknowledged (board edit, rollback, set-turn, clock override) | Falling fourth (D4 → A3), triangle wave |

Where the triggers live:

- **Turn and vote**: `useTurnNotifications`, in a match the player is seated in. It remembers the real match's last turn while the player is in Hypothetical Mode, so a turn that resolves meanwhile still chimes when they are put back on the real board.
- **Press**: `usePressSounds` ([`hooks/useMatchSounds.ts`](../../frontend/src/hooks/useMatchSounds.ts)) listens to `pressStore.subscribeIncoming`, which reports each message added after the feed's first read, once, for the match and seat on screen only. `classifyPressSound` (in [`utils/soundNotifications.ts`](../../frontend/src/utils/soundNotifications.ts)) reads the viewer's copy: `sender` null or `anonymous` → `anon`, `recipients` non-empty → `dm`, otherwise `public`. The viewer's own message (only its author's copy names them) plays nothing.
- **Host action**: `useAdminSounds` compares `getUnacknowledgedAdminEntries` with what it saw last for the same match. The server records the acting host as having acknowledged their own entry, so it never chimes them.

All three are called from `useAppSync`.

---

## How a Sound Is Decided

```mermaid
flowchart LR
    WS["game_update / press push"] --> Triggers["useTurnNotifications<br/>usePressSounds<br/>useAdminSounds"]
    Triggers --> Play["playSoundNotification(kind, prefs)"]
    Play --> Allowed{"isSoundAllowed:<br/>master switch, event switch,<br/>soundWhen vs document.hidden"}
    Allowed -->|no| Silent["silence"]
    Allowed -->|yes| Throttle{"per-kind cooldown<br/>(SOUND_COOLDOWN_MS)"}
    Throttle -->|cooling down| Silent
    Throttle -->|free| Chime["playAttentionChime(kind)"]
```

- **Coalescing**: a batch of press plays each kind once (`pressSoundsFor`), and each kind then stays quiet for `SOUND_COOLDOWN_MS`, so a burst never stacks. Different kinds (a turn plus a host rollback) each play once.
- **Sequencing**: `playAttentionChime` schedules notes on `AudioContext.currentTime`, never `setTimeout` (which browsers throttle in background tabs). A chime asked for while another is ringing starts once it ends, so two kinds never blur together.

---

## User Controls & Browser Autoplay Rules

- **Settings**: the Notifications tab of Display Settings (`SoundSettingsSection.tsx`, rendered by `DisplaySettingsMenu.tsx`) has a master **Sound effects** switch, one switch per event, and **Always** (the default: chimes play while the game is on screen too) or **Only in a background tab**. They are display preferences (`soundNotifications`, `soundEvents`, `soundWhen` in `displayPrefs.ts`), saved in this browser only, and repaired by `sanitizeDisplayPrefs` one switch at a time. The per-event switches are disabled, but keep their values, while the master switch is off.
- **Autoplay unlock**: `setupAudioUnlock()` registers one-time `pointerdown` and `keydown` listeners to create/resume the shared `AudioContext` on the player's first interaction. While audio is still locked, chimes are silently skipped.

---

## Turn Emails

When a turn resolves in a match whose pace is **long** (`TimerSettings.mode`, [Turn Clock](turn-clock.md)), the players who must act in the phase now open get one email that leads with what is due: the subject names the phase now open and the deadline's day (`<match>: Fall 1901 orders due Sat 12 Dec`; `retreats` or `builds` for those phases, no day without a running clock), the first line gives their power and the full deadline in UTC, and the second the turn that resolved (#494, #751). Inbox summaries read the top of a message, so the due line must stay first. Then come a link to `/game/<id>`, a one-click unsubscribe link and a `Questions? privacy@traitoro.us` contact line (`CONTACT_EMAIL` in `turn_email.py`, the same address as the frontend's `LEGAL_CONTACT_EMAIL`). When the resolution ends the match, every seated player gets one naming the winner. Live and untimed matches never email, so a fast game cannot flood an inbox.

- **Where it happens.** `execute_adjudication` (`services/turn_service.py`) calls `notify_turn_resolved` (`services/notifications/adjudication.py`) after its resolution loop and outside the game's lock. A Movement phase that runs straight through Retreats and Adjustments nobody waits for is one email, named after the turn that started it. Both paths that resolve a turn go through it: a live finalize and the offline `pg_cron` tick ([Runtime & Infrastructure](../architecture/runtime-and-infrastructure.md)). It is awaited before the request returns, because Cloud Run gives a revision no CPU after the response.
- **Who.** Signed-in seats only (a guest has no address), not surrendered, whose power `get_required_finalizing_powers` says must act next; everyone seated at the end. A player who turned emails off, or whose Supabase Auth address is not confirmed, is skipped.
- **Once per turn.** Before sending, the backend inserts a `notification_log` row per (match, turn, account) and emails only the rows it inserted, so a retried tick or a second caller never sends a turn twice. Resend also gets an `Idempotency-Key` of `adj-<game_id>-<turn>`. A failed claim sends nothing: at most once, never at least once.
- **Never in the way.** A Supabase or Resend failure is logged by status code (never an address or a body) and the turn stands. Each batch is reported as an `email_batch` telemetry event.
- **The setting.** Account Settings' **Turn Emails** card switches it (`GET`/`PUT /api/notifications/settings`); it is on by default and is saved on the account, not the browser. Every email carries `List-Unsubscribe` and `List-Unsubscribe-Post` headers (RFC 8058). Opening the link shows a confirm button rather than unsubscribing at once, because mail scanners open links on their own; a mail client's one-click unsubscribe POSTs to the same address.
- **The look.** The HTML is the 1901 theme's telegram ([Themes](themes.md)): typed in capitals on a buff telegraph form on the umber desk, with To and Match fields, the deadline in a red rubber stamp (a green GAME OVER stamp at the end of a match) and a dark button with gold lettering. It is email-safe: tables, inline styles, fonts every machine has and no gradients; the capitals come from `text-transform`, so the plain-text part and any client that drops it keep normal sentences. Because the form header comes first, a hidden preheader carries the due line so it still leads the inbox preview.
- **Seeing a change.** `scripts/render_turn_emails.py` renders each kind of email at desktop and phone sizes, before and after a change ([Development](../guides/development.md#rendering-turn-emails)).
- **Off until configured.** Turn emails need `RESEND_API_KEY`, `PUBLIC_APP_URL` and Supabase ([Google Cloud Deployment](../guides/google-cloud-deployment.md)). Without them nothing is sent and the card says the server is not sending emails yet.

---

## In-app Notifications

A bell in the top bar (`NotificationBell`, next to the account menu in `TopHeader` and `CompactTopBar`) counts a signed-in player's unread notices, `9+` above nine; guests get no bell. On a phone board the bar has no room for it, so the account menu's trigger shows the count and its **Notifications** item (in the menu on every layout) opens the page. It opens `/notifications` (`NotificationsPage`, `viewMode` `'notifications'`), the notices newest first, each linking to its match: clicking one marks it read and opens the match (`openGameById`), and **Mark all read** clears the bell (#683).

- **What makes a notice.** The same two events as a turn email: `orders_due` (a turn resolved and the player's power must act in the phase now open) and `game_over` (the resolution ended the match), for the same people (`turn_recipients`: signed-in seats, not surrendered). Unlike emails they are written for **every** pace, live, long and untimed, and whatever the email setting. `execute_adjudication` calls `record_turn_notices` (`services/notifications/feed.py`) once per run, outside the lock and before the email; it never raises, so a failed write leaves the turn standing.
- **One line per match.** Writing a turn's `orders_due` notices deletes the match's `orders_due` notices about any other turn, for every account (the turn has passed for all of them), and a `game_over` deletes them all. So a fast match never shows more than one "orders due" line. Writing the same turn again (a retried resolution) keeps the existing row and its read state (`unique (user_id, game_code, kind, turn_label)`).
- **When a notice is read.** When the player clicks it, presses Mark all read, or finalizes their orders for that turn (`clear_orders_due` in `POST /api/finalize`). **A match on screen never adds to the count**: `useNotificationSync` (called from `useAppSync`) marks the notices of the match open in `viewMode` `'multiplayer'` read as soon as the count names it (`unread_game_ids`), and a background tab waits until it is shown.
- **Keeping the count live.** `notificationStore` (`lib/notificationStore.ts`) holds the count outside React, like `pressStore`. It is fetched (`GET /api/notifications/unread`) on sign-in, when the tab comes back into view, every two minutes while on screen, and when a socket says something changed: a game socket gets `{"type": "notifications_changed"}` (`manager.notify_accounts`, sent only to sockets signed in as an account that was told), and the anonymous lobby socket's `lobby_update` asks too. Requests are spaced `REFRESH_SPACING_MS` apart, so a burst of socket messages is one fetch.
- **Stored.** `public.notifications`, the backend's alone (service role), deleted after 30 days by the daily `prune_notifications` `pg_cron` job and with the account or match ([Database](../architecture/database.md)). Without Supabase (local development) notices live in the server's memory, for demo sign-ins too.

---

## One Stream, Several Channels (planned, #830)

> **Status: design, not built yet.** The sections above describe what runs today. This section is the agreed target for unifying turn emails and the bell and adding Web Push. #831 (one event record and per-channel settings) and #832 (Web Push) build it, and #833 tracks an optional deadline reminder. Each PR moves the parts it ships into the sections above and deletes them here.

Today turn emails and the bell are two systems. Both start in `execute_adjudication` and use `turn_recipients`, but they have separate tables, separate ways of avoiding repeats (the `notification_log` ledger and the `unique` notice key) and separate settings (only email can be turned off). The target is **one notice per event, with each channel delivering from it**.

- **The notice is the event.** `record_turn_notices` keeps writing one `public.notifications` row per account for every pace, as it does today. `record_notices` already returns only the accounts whose row it *inserted*; a retried resolution inserts nothing. Email and push then go out only to those accounts, so a channel can send a turn at most once without its own ledger. That retires `notification_log`: one release stops writing it while keeping it readable, and a later migration drops it. Rows deleted by the 30-day prune or a newer turn no longer matter for avoiding repeats, because a resolution is only retried within seconds of the first attempt.
- **Channels.** *In-app* is always on: it is a passive inbox inside the app and reaches nobody outside it. *Email* and *push* are out-of-band and both follow the email rule: **long-pace matches only** (`emails_turns`), so a live or untimed match never pings a phone or an inbox. Both still need the account's own switch to be on.
- **Settings: one switch per channel.** `notification_settings` gains `push_on_adjudication boolean not null default false` beside `email_on_adjudication` (default `true`), so existing accounts keep today's behaviour and no row still means email on and push off. Both kinds of notice (`orders_due`, `game_over`) go to every channel that is on; a grid per kind waits until there are more kinds. `GET`/`PUT /api/notifications/settings` carries both fields, and the Account Settings card becomes a **Notifications** card with one switch per channel. The unsubscribe token and link stay as they are and turn off email only.
- **Read state stays channel-agnostic.** Opening the match or finalizing orders already marks its notices read (`useNotificationSync`, `clear_orders_due`), whichever channel brought the player back. An email link or a push tap opens `/game/<id>` and needs nothing extra.
- **Web Push.**
  - *Subscriptions:* a service-role-only `public.push_subscriptions` table with one row per account and device: `user_id`, the push service `endpoint` (unique) and its `p256dh`/`auth` keys, and `created_at`. It is deleted with the account and the row is removed when the push service answers `404`/`410`.
  - *Registering a device:* the frontend gets a service worker. Subscribing calls `POST /api/notifications/push`, which takes the account from the token alone; unsubscribing calls `DELETE`.
  - *Sending:* push is sent in the same awaited step as email, with no background thread. The signing key (VAPID) is a Cloud Run secret, and without it nothing is sent and the switch says so, like email.
  - *iOS:* push works only for the installed app (#695).
  - *Payload:* the same fields an in-app notice may hold (match name, the reader's own power, the deadline, the winner) plus the match link. It is encrypted to the device as the Web Push standard requires, and it never contains orders, press or other players.
- **Legal.** The push PR updates the Privacy Policy, because subscription endpoints are a new kind of stored data tied to a device, and it says how they are deleted.

---

## Invariants

- **No chime on initial load or game switch**: each trigger compares against what it saw last for the same game, and the press store never reports the first read of a feed.
- **The sound never leaks secrets**: a press sound is decided only from the copy the viewer was sent. An anonymous message always plays `anon`, never the `dm` or `public` chime, and a spectator only ever hears the public box.
- **Your own actions never chime you**: neither your own press (signed or anonymous) nor your own host actions.
- **No chime for turns you step through yourself**: solo sandboxes and Hypothetical Mode (`sbx_`) never play the turn chime.
- **Client only**: sound settings are display preferences and never enter `GameState` or reach the backend.
- **A turn email says only what every player can see**: the match name, the turn, the reader's own power, the deadline and the winner. Never orders, press, other players' names or a passcode.
- **A notice says only what a turn email may say**: the match's name, the turn, the reader's own power, the deadline and the winner. The `notifications_changed` socket message carries nothing at all; the count comes over HTTP with the caller's token.
- **Each account sees and marks only its own notices**: every `/api/notifications` route takes the account from the token alone and filters by it; a `user_id` in a body or query is ignored.
- **The match on screen never adds to the bell.**
- **Addresses are read, never kept**: they come from Supabase Auth with the service role key at send time and are not stored, cached or logged ([Identity and Auth](../architecture/identity-and-auth.md#pii-stripping)).

---

## Related Docs

- [Press & Diplomacy](press-and-diplomacy.md)
- [Admin and creator controls](admin-and-creator-controls.md)
- [Turn Clock](turn-clock.md)
- [State Management & API Sync](../frontend/state-management.md)
- [Dual Collapsible Sidebars & Top Bar](../frontend/sidebar-and-controls.md)
