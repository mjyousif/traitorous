# Privacy Policy Page (`/privacy`)

A public page that tells players what Traitorous stores about them, why, who processes it, how long it is kept and how to delete it. Anyone can read it, signed in or not. The text is written from what the code actually does, so it has to change when the data the app collects changes.

## Contents

- [Where it is reached](#where-it-is-reached)
- [What the policy describes](#what-the-policy-describes)
- [Keeping it true](#keeping-it-true)

## Where it is reached

```mermaid
flowchart LR
    Footer["LobbyView footer"] -->|"Privacy Policy link, same tab"| Page["PrivacyPolicyPage (/privacy)"]
    Auth["AuthModal (sign in / sign up)"] -->|"Privacy Policy link, new tab"| Page["PrivacyPolicyPage (/privacy)"]
    Menu["AccountDropdownMenu"] -->|"Privacy Policy, new tab"| Page
    Url["Address bar /privacy"] -->|"parseGameRoute: kind 'privacy'"| Page
```

- The lobby footer links it beside the build badge. Google's OAuth verification checks that the home page links the privacy policy, so this link must stay on the lobby. The lobby has nothing to lose, so it opens in the same tab.
- The sign-in modal shows a note under the form linking the policy, so it is in front of everyone before they create an account (Google's OAuth consent screen also needs the URL).
- The account menu has a **Privacy Policy** item for everyone, guests included.
- The modal and menu links open `/privacy` in a new tab, so following one never drops a board or a sandbox. Loaded directly, `/privacy` opens `viewMode` `'privacy'` and Back/Forward return to it (`useGameRoute`, `openPrivacy` in `useSearchAndProfile`). It listens on the lobby socket like the other off-board pages.

## What the policy describes

| Data | Where it lives | What the page says |
| :--- | :--- | :--- |
| Email, OAuth name, passkey public key | Supabase Auth | Stored for the account; email never shown to others |
| Auth emails (magic link, password reset, confirmation, email change) | Supabase Auth sends them through Resend SMTP (`scripts/configure_supabase_auth_smtp.py`, [deployment guide](../guides/google-cloud-deployment.md#auth-emails-through-resend-smtp)) | Resend is named as the processor for sign-in emails as well as turn emails; it gets the address and the email text |
| Display name, portrait, career stats | `public.profiles`, game records | Public, so players can see who they play |
| Games, seats, orders, history | `multiplayer_games`, `game_participants`, `game_phases` | Orders hidden until their turn resolves, then public |
| Press | `press_threads`, `press_messages`, OpenAI Moderation API (when enabled) | Private threads only for their members; anonymous authors stored but never shown; non-empty message text only (no user, game, or IP metadata) checked via OpenAI Moderation |
| Turn emails (#494) | `notification_settings` (on/off, optional IANA timezone, unsubscribe token); the address is read from Supabase Auth at send time and passed to Resend | Long matches only; turn off in Account Settings or by the link in each email; optional timezone used only to format email deadlines (never shown to other players); Resend gets the address and the email text, never orders or press |
| In-app notifications (#683) | `public.notifications` (one row per notice: account, match, kind, turn, read time, and a payload of the match name, the reader's own power, the deadline and the winner); pruned after 30 days by `prune_notifications` | Kept for the bell; never orders, messages or other players' names; deleted after 30 days or with the account or match |
| Display preferences | `localStorage` | Kept in the browser only, not on the account |
| Browser storage | `localStorage`: the Supabase session, display preferences (`utils/displayPrefs.ts`), sidebar widths (`utils/sidebarWidth.ts`), press read marks (`utils/pressHelpers.ts`) | Keeps the player signed in and remembers settings; no advertising or tracking cookies. Nothing else is kept in the browser (the lobby's sandbox needs an account and lives in the database) |
| Request logs (IP, URL, user agent) | Cloud Run / Cloud Logging | Kept 30 days (Cloud Logging's default `_Default` bucket) |
| Endpoint telemetry | `backend/telemetry.py` | Route template, status and latency only; no user, game or address |
| Client crash reports | `POST /api/client-errors` -> `backend/telemetry.py` (`client_error`) | Error message, trimmed component stack, app version and route template only; IDs, queries, emails, tokens, orders and press stripped |
| Wrong-passcode counts | `security/passcode.py`, memory only | Counted by IP, never saved |
| Finished-game statistics | `public.game_results` | No personal data, kept after the game is deleted |
| Page assets, fonts included | This server (`frontend/src/styles/fonts.css`, Fontsource npm packages) | Nothing is loaded from a font, analytics or ad service, so a page view reaches no third party |
| Custom map terrain tiles | AWS Open Data (`elevation-tiles-prod`), fetched directly by the browser when baking relief on Map Studio maps (`frontend/src/map/terrariumTerrain.ts`) | AWS receives the visitor's IP address and tile coordinates only; no account or game data |

Players delete their own account from Account Settings ([Account Deletion](account-deletion.md)), and the page says what that removes and what stays (finished games keep the seat under "Former envoy", statistics hold no personal data). Access and correction requests, and deletion for a player who cannot sign in, go to `privacy@traitoro.us` (`LEGAL_CONTACT_EMAIL` in `components/legal/LegalContactLink.tsx`, shared with the [Terms of Service](terms-of-service.md)), which Porkbun forwards to the maintainer.

## Keeping it true

- **Invariant**: every asset a page loads (fonts, scripts, styles) comes from the app's own origin, and the CSP's `font-src` and `style-src` allow only `'self'`. A font CDN such as Google Fonts receives each visitor's IP address before any consent, which a German court held breaches GDPR (#592). A new web font is added as a Fontsource npm package in `styles/fonts.css`.
- **Invariant**: a change that adds or removes stored personal data (a new account field, a new log line holding an id or address, a new analytics or third-party service, new browser storage, a different log retention) updates `PrivacyPolicyPage.tsx`, its `PRIVACY_POLICY_UPDATED` date and the table above in the same PR.
