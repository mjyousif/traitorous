# Sign-In & Account Settings

Anyone can watch a public match without an account. Hosting, taking a seat on the hosted site, and opening a sandbox need one. A player signs up or in from the **Diplomatic Credentials** dialog with a password, an emailed sign-in link, Google or Discord, or a passkey, and then manages their public username, portrait, passkeys and the account itself on the **Account Settings** page (`/settings`). This page explains those flows and the rules that keep an account's email private. How the server verifies who a caller is lives in [Identity & Auth](../architecture/identity-and-auth.md).

## Contents

- [What the Player Sees](#what-the-player-sees)
- [Signing Up and In](#signing-up-and-in)
- [Choosing a Username](#choosing-a-username)
- [Account Settings](#account-settings)
- [Invariants](#invariants)
- [Related Docs](#related-docs)

## What the Player Sees

- **Sign In** is in the account menu, in the lobby's My Games box for a guest, and wherever an action needs an account (claiming a seat, New Sandbox, hosting), which opens the dialog with a line saying why.
- **The dialog** has three tabs, **Sign In**, **Create Account** and **Magic Link**, above **Continue with Google**, **Continue with Discord** and **Sign in with a passkey**. It links the [Privacy Policy](privacy-policy.md) and [Terms of Service](terms-of-service.md).
- **Account Settings** (account menu, or **Edit Profile** on the player's own profile) is grouped into **Profile** (public username, portrait), **Security** (change password, change email with the private current email shown, passkeys) and **Account** (sign out, delete account), with a sticky jump nav at the top. The portrait gallery stays collapsed behind **Change Portrait**. A guest who opens it is asked to sign in.

## Signing Up and In

```mermaid
flowchart LR
    D["Diplomatic Credentials dialog"] -->|"Sign In: email or username + password"| L["POST /api/account/login<br/>rate limited per address, counting attempts in flight"]
    D -->|"Forgot password?: email or username"| PR["POST /api/account/password-reset<br/>rate limited per address"]
    D -->|"Magic Link: email or username"| M["POST /api/account/magic-link<br/>rate limited per address"]
    D -->|"Create Account: email, password, username"| SU["Supabase Auth sign-up"]
    D -->|"Google · Discord"| O["Supabase OAuth redirect"]
    D -->|"Passkey"| PK["Supabase WebAuthn"]
    L --> S["Supabase session (JWT)"]
    PR -->|"recovery link in email"| R["Set a new password modal<br/>(PASSWORD_RECOVERY → updateUser)"]
    R --> S
    M -->|"link in email"| S
    SU --> S
    O --> S
    PK --> S
    S --> APP["authedFetch sends the token<br/>on every request"]
```

- **Every way in ends in an ordinary Supabase session.** The backend verifies its token the same way whichever method was used, and finds the player's seats and sandboxes from it.
- **A username works as well as an email** for a password sign-in, a password reset or a magic link (both on the signed-out landing page and in the **Diplomatic Credentials** dialog). The server looks the email up itself (`/api/account/login`, `/api/account/password-reset`, `/api/account/magic-link`) and never sends it back, so typing someone's username reveals nothing about their email. A magic link or password reset for an unknown username or email sends nothing and answers with the same generic confirmation.
- **Wrong guesses and reset requests are limited.** All three routes allow 10 attempts per client address in 10 minutes, then answer `429`. A successful password sign-in clears the login count.
- **One email per address about once a minute.** Supabase Auth refuses a second magic link or reset email to the same address inside its cooldown. The backend answers `429` with "wait a minute" (`SupabaseRateLimited`), never the `503` "Authentication service unavailable" kept for real outages. A link opens a session in whichever browser follows it, so to sign in on a second device, request the link there and open the email there.
- **Recovery landing.** Opening the emailed reset link fires Supabase's `PASSWORD_RECOVERY` auth event and opens the **Set a New Password** modal (`updateUser({ password })`).
- **A magic link to a new email creates the account** (only for an email; a username must already exist).
- **Passkeys** are added after signing in, under Account Settings. The dialog also offers saved passkeys in the email field's autofill. They work only on the site's own domain, and the dialog says so elsewhere ([Passkeys](../architecture/identity-and-auth.md#passkeys)).
- **Local development** without Supabase signs in a demo player instead, with no password ([Local Demo Sign-In](../guides/development.md#local-demo-sign-in)).

## Choosing a Username

A player's public name is their **username** (a profile row keyed by their account id), never anything from their email.

- **At sign-up** the dialog asks for one. A player who arrives without one (by Google, Discord or a magic link) is asked to choose it straight away (`GuestUsernameSetup` on the lobby landing); until then they show under a generated name such as "Envoy 4821", which the form offers so they can keep it.
- **Rules**: 2 to 24 characters after collapsing spaces, and no `@`, checked by the form, the server (`422`) and a database trigger.
- **Unique**: no two accounts share a username, ignoring case and spacing (a database index; a rename to a taken one answers `409`). Plain "Envoy" is reserved: it is what the app shows when it cannot read a name. Signing up with a taken username still creates the account, under a generated name, and the player is asked to choose another.
- **The profile's name wins.** The browser session keeps its own copy of the username, so `useAuthSession` reads the stored one after sign-in and shows that.
- **Changing it** (`PATCH /api/account/profile`) and updating a portrait (`PUT /api/account/portrait`) persist to `public.profiles` **before** updating `PROFILE_NAMES`/`PROFILE_META` or broadcasting (`503` on DB failure when persistence is enabled for a UUID user), then push the new name to everyone watching them and to the lobby. `ensure_profile_meta_loaded` refetches when a cached entry lacks `created_at`. Names are looked up by account id when a match is shown, so no match keeps the old one.

## Account Settings

| Card | What it does | Route |
| :--- | :--- | :--- |
| Identity | Edits the public username | `PATCH /api/account/profile` |
| Profile Portrait | Picks one of the bundled public-domain portraits of First World War leaders, filtered by nation, or removes it; shown on the profile page and in search | `PUT /api/account/portrait` |
| Sign-in | Changes or sets the account password, and starts an email change, which Supabase confirms by emailing both the old and new addresses | Supabase Auth (`updateUser`) |
| Passkeys | Adds, renames and removes passkeys | Supabase Auth |
| Notifications | Turns turn emails on or off: in long matches, an email when a turn resolves and the player has orders to give or the game ends; in-app bell notices are always on ([Turn Emails](notifications-and-sound.md#turn-emails)) | `GET`/`PUT /api/notifications/settings` |
| Session | Signs out on this device | Supabase Auth |
| Delete Account | Deletes the account after the player types `DELETE` | `DELETE /api/account` ([Account Deletion](account-deletion.md)) |

- **A portrait is an id, not an upload.** The server takes only a name matching `^[a-z0-9_]{1,40}$` and stores the bundled image's path, so no player-supplied image is ever stored or served.
- **Display settings** are saved to the account too, but they are changed from the Display Settings dialog, not this page ([Display Settings](display-settings.md)).

## Invariants

- **Who is calling comes only from the verified token.** Nothing reads a user id or email from a header or a request body.
- **Names resolve by account id, never by email.** No public name is ever taken from an email address, and `@` is refused in usernames at sign-up, on change and in the database.
- **A username signs in only the one account that holds it.** A lookup that finds none or more than one, or plain "Envoy", finds no account.
- **Emails never leave the server to anyone else.** Sign-in by username never returns the email, and summaries, profiles, logs and game saves hold no email.
- **A guest seat exists only in local mode.** On the hosted site, taking a seat needs an account ([Local mode and hosted](../architecture/identity-and-auth.md#local-mode-and-hosted)).
- **Sign-out and account deletion clear account-scoped client state.** `useBoardExits` clears `matchPasscodes`, resets active board/seat state (`resetSession`, bumping `boardRequestSeq`), clears sandbox state (`clearSandbox`), and returns off-lobby views to `'lobby'`; `fetchMyGames` guards against stale replies with `myGamesSeqRef`; and `NotificationsFeed` remounts keyed by `user.id`.
- **A change to what an account stores** (a new field, a new sign-in provider) updates the [Privacy Policy](privacy-policy.md) in the same PR.

## Related Docs

- [Identity & Auth](../architecture/identity-and-auth.md): token verification, identity tiers, passkeys and profiles.
- [Account Deletion](account-deletion.md): what deleting an account does.
- [Global Search & User Profiles](search-and-profiles.md): the public profile page the username and portrait appear on.
- [Display Settings](display-settings.md): the per-player view settings saved to the account.
- [API Reference](../backend/api-reference.md): the account endpoints.
