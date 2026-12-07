# Notifications & Sound Effects

Traitorous tells players what is happening in their match without them looking: the browser tab title shows when their orders or a clock vote are due, a toast sums up each phase that completes, and a short synthesized chime plays for each kind of match event, each one different enough to tell apart by ear.

## Contents

- [Attention Detection (`computeTurnAttention`)](#attention-detection-computeturnattention)
- [Browser Tab Title Indicators](#browser-tab-title-indicators)
- [Phase Toasts](#phase-toasts)
- [Sound Events](#sound-events)
- [How a Sound Is Decided](#how-a-sound-is-decided)
- [User Controls & Browser Autoplay Rules](#user-controls--browser-autoplay-rules)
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

## Phase Toasts

When a phase of the open game completes, a toast under the top bar says what happened (#553):

> **Spring 1902 Movement resolved**
> Your fleet in Black Sea was dislodged. You gained Smyrna and lost Bulgaria (6 centres). Spring 1902 Retreats: 1 unit to retreat.
> *View results*

- **One detection** (`usePhaseAdvance`, called once through `usePhaseToasts` in `useAppSync`) notices the live turn changing, whatever brought it: the socket, the fallback poll, resolving it yourself, a deadline, or coming back. It runs in an effect, once per change. Hypothetical Mode turns never count, and a rollback (the turn going back) is no advance. The turn chime hangs off the same detection, so the chime and the toast never disagree.
- **Coming back.** The last live turn seen in each game is kept in `localStorage` (`traitorous_last_seen_turns`, `utils/lastSeenTurns.ts`, the newest 50 games, sanitized on read) with the player's own centres then. A reload or a later visit that finds the board further on shows the toast for everything since ("3 turns resolved since Spring 1902 Movement"), but plays no chime.
- **Content** (`buildPhaseSummary`, `utils/phaseSummary.ts`) compares only the player's own board before and after: their dislodged units, the centres they gained and lost (through `supplyCenterOwners`), and what the new phase asks of them (retreats, builds or disbands with the count, or orders due with the deadline while the clock runs). A game-over line names the winner or the draw. A spectator gets the turn alone, and a solo sandbox a short "Resolved Spring 1902 Movement". It never reads `preview` or another power's orders, and the player's power is their seat (`lockedPower`), never `active_power`.
- **View results** opens the newest resolved phase in the turn selector.
- **The slot.** A phase toast has its own place (`useToast().showPhaseToast`), so it and the one-line banner never overwrite each other. It stays 10 seconds and can be dismissed. On a phone both drop from under the top bar, the phase toast first.
- **Off switch.** Display Settings → Notifications → *Phase summaries* (`DisplayPrefs.phaseToasts`, default on). The chime has its own switches.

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

- **Turn**: `usePhaseToasts`, from the shared detection above, in a match the player is seated in and only for a turn that changed while they watched. The detection keeps the real match's last turn while the player is in Hypothetical Mode, so a turn that resolves meanwhile still chimes when they are put back on the real board.
- **Vote**: `useTurnNotifications`, in a match the player is seated in.
- **Press**: `usePressSounds` ([`hooks/useMatchSounds.ts`](../../frontend/src/hooks/useMatchSounds.ts)) listens to `pressStore.subscribeIncoming`, which reports each message added after the feed's first read, once, for the match and seat on screen only. `classifyPressSound` (in [`utils/soundNotifications.ts`](../../frontend/src/utils/soundNotifications.ts)) reads the viewer's copy: `sender` null or `anonymous` → `anon`, `recipients` non-empty → `dm`, otherwise `public`. The viewer's own message (only its author's copy names them) plays nothing.
- **Host action**: `useAdminSounds` compares `getUnacknowledgedAdminEntries` with what it saw last for the same match. The server records the acting host as having acknowledged their own entry, so it never chimes them.

All three are called from `useAppSync`.

---

## How a Sound Is Decided

```mermaid
flowchart LR
    WS["game_update / press push"] --> Triggers["usePhaseToasts (turn)<br/>useTurnNotifications (vote)<br/>usePressSounds<br/>useAdminSounds"]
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

- **Settings**: the Notifications tab of Display Settings (`SoundSettingsSection.tsx`, rendered by `DisplaySettingsMenu.tsx`) has a master **Sound effects** switch, one switch per event, and **Always** (the default: chimes play while the game is on screen too) or **Only in a background tab**. They are display preferences (`soundNotifications`, `soundEvents`, `soundWhen` in `displayPrefs.ts`), saved on the device and to the account's `user_metadata`, and repaired by `sanitizeDisplayPrefs` one switch at a time. The per-event switches are disabled, but keep their values, while the master switch is off.
- **Autoplay unlock**: `setupAudioUnlock()` registers one-time `pointerdown` and `keydown` listeners to create/resume the shared `AudioContext` on the player's first interaction. While audio is still locked, chimes are silently skipped.

---

## Invariants

- **No chime on initial load or game switch**: each trigger compares against what it saw last for the same game, and the press store never reports the first read of a feed.
- **The sound never leaks secrets**: a press sound is decided only from the copy the viewer was sent. An anonymous message always plays `anon`, never the `dm` or `public` chime, and a spectator only ever hears the public box.
- **Your own actions never chime you**: neither your own press (signed or anonymous) nor your own host actions.
- **No chime for turns you step through yourself**: solo sandboxes and Hypothetical Mode (`sbx_`) never play the turn chime.
- **Client only**: sound settings are display preferences and never enter `GameState` or reach the backend.

---

## Related Docs

- [Press & Diplomacy](press-and-diplomacy.md)
- [Admin and creator controls](admin-and-creator-controls.md)
- [Turn Clock](turn-clock.md)
- [State Management & API Sync](../frontend/state-management.md)
- [Dual Collapsible Sidebars & Top Bar](../frontend/sidebar-and-controls.md)
