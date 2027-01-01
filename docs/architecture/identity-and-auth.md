# Identity and Auth

This document explains who a caller is to the Traitorous backend: how Supabase JWTs are verified, how guests, signed-in players and the local development sign-in differ, how profiles supply public names, how seats are tied to identities, who counts as a match creator, how private-match passcodes and their wrong-guess limit work, and how personal data is stripped before it leaves the server. What each identity is then *allowed to see or do* is described in [Secrecy and Authorization](secrecy-and-authorization.md).

## Contents

- [Identity tiers](#identity-tiers)
- [Token verification](#token-verification)
- [Local mode and hosted](#local-mode-and-hosted)
- [Local demo and dev sign-in](#local-demo-and-dev-sign-in)
- [Passkeys](#passkeys)
- [Profiles and display names](#profiles-and-display-names)
- [Seat ownership](#seat-ownership)
- [Creator and admin](#creator-and-admin)
- [Private match passcodes](#private-match-passcodes)
- [PII stripping](#pii-stripping)
- [Deleted accounts](#deleted-accounts)
- [Related docs](#related-docs)

## Identity tiers

Authentication is optional on most routes. The `get_current_user` dependency returns an `AuthUser` (`user_id`, `is_authenticated`) or `None`, and the rest of the backend treats `None` as a guest. Routes that require a sign-in or a real Supabase account UUID declare `Depends(require_authenticated_user)` or `Depends(require_account_user)` from `backend/security/deps.py` directly on the route. Emails are never read from JWTs, stored in game/admin blobs, or used for identity matching.

| Tier | Token | How the backend treats it |
| :--- | :--- | :--- |
| **Guest** | none | Can watch matches. Making a sandbox needs an account. Only in local mode (see [Local mode and hosted](#local-mode-and-hosted)) may a guest hold a *guest seat* (a seat whose user id is not a Supabase UUID); a hosted server seats nobody without a token. Never commands a seat held by a registered user. |
| **Signed in** | Supabase JWT | Holds seats strictly by `user_id` (UUID), can host matches, own saved sandboxes, and set a profile name. |
| **Local demo / dev** | unsigned token, local only | A throwaway identity for running without Supabase; accepted only when the backend allows insecure dev auth. |

A frontend request attaches the token through `authedFetch`; the server finds a player's seat and saved sandboxes from it, so a call without a token is treated as a stranger's.

```mermaid
flowchart TD
    Req["Request with optional Bearer token"] --> Has{"token present?"}
    Has -->|no| Guest["AuthUser = None (guest)"]
    Has -->|yes| Alg{"algorithm in header"}
    Alg -->|ES256| Asym["Verify with SUPABASE_JWT_PUBLIC_KEY, else the JWKS of SUPABASE_URL"]
    Alg -->|HS256| Sym["Verify with SUPABASE_JWT_SECRET"]
    Alg -->|"none"| Dev{"insecure dev auth allowed?"}
    Dev -->|yes| Unsigned["Trust unsigned sub, if it has an unexpired exp"]
    Dev -->|no| Reject["401"]
    Asym --> Claims["Check sub present, aud is authenticated, not expired"]
    Sym --> Claims
    Claims --> User["AuthUser (user_id)"]
```

## Token verification

`backend/security/auth.py` verifies Supabase-issued JWTs:

- **ES256** (asymmetric): verified with `SUPABASE_JWT_PUBLIC_KEY` when set, otherwise against the project's JWKS endpoint derived from `SUPABASE_URL` (the JWKS client is cached with a short 5 s timeout). Verification runs off the event loop via `run_in_threadpool`, so a slow or unreachable JWKS endpoint does not stall other requests; connection failures (`PyJWKClientConnectionError`) log a warning and return **503** ("Authentication service is temporarily unavailable. Try again.").
- **HS256** (symmetric): verified with `SUPABASE_JWT_SECRET`.
- A non-string or missing `alg` header, `alg: "none"`, or any other algorithm is rejected with 401. PyJWT natively enforces `audience="authenticated"` (tokens missing `aud` or carrying another audience are rejected) and `require: ["sub", "exp"]`, and `sub` must be a non-empty string. Expired or otherwise invalid tokens give 401.
- If no key, secret or Supabase URL is configured at all, a production server answers 500 ("authentication provider is not configured") rather than trusting anything.

**Identity comes only from the token.** No route reads an `X-User-Id` or `X-User-Email` header, and request bodies carry no `user_id` / `email` for admin actions. A `user_id` in a create, join, leave, surrender or save-sandbox body is read only through `resolve_seat_user`: a signed-in caller is their token's id whatever the body says, and a caller with no token may name a guest seat id only in local mode, and never an account (UUID) id (401), so nobody can sit down, or skip a private match's passcode, as another player.

A rejected token answers a generic `Invalid authentication token.`; the library's reason is logged, not returned.

**Insecure dev fallback.** A single consolidated check at the top of `_verify_token` routes requests to `decode_unverified_dev_token` when `ALLOW_INSECURE_DEV_AUTH=true` (and the server is not hosted). `decode_unverified_dev_token` requires an `exp` claim, refuses an expired one (401), and requires `sub` to be either omitted/`null` (defaulting to `"dev_user"`) or a non-empty string (401 otherwise), so a demo token that leaks stops working and none lives forever. `ENVIRONMENT=development` or `test` alone does not enable it. Even with the flag it stays off on Cloud Run (`K_SERVICE` or `K_REVISION` set) and under `ENVIRONMENT=production`, and the refusal is logged once at `ERROR`. Otherwise `alg: none` is rejected with 401. Treat this switch as a deployment-safety boundary: it must never be on in production.

The game WebSocket verifies the same token through the same function, but receives it in a first `auth` message rather than a header (see [the handshake](secrecy-and-authorization.md#websocket-handshake-and-broadcast)).

## Local mode and hosted

`backend/runtime_mode.py` is the one place that decides whether the server runs on a developer's machine. Local mode is opt-in (`ENVIRONMENT=development` or `test`; the launchers, the E2E runner and the test suite set it), and a process with neither is treated as production. Hosted always wins: on Cloud Run (`K_SERVICE` / `K_REVISION`) or under `ENVIRONMENT=production`, nothing local turns on, whatever else is set. These ask it:

| Local-only | Gate |
| :--- | :--- |
| Unsigned dev tokens | `ALLOW_INSECURE_DEV_AUTH=true` and not hosted |
| `POST /api/test/seed` | local mode or `ENABLE_TEST_SEED_ENDPOINT=1`, and not hosted |
| Guest seats (create, claim or command a seat without a token) | local mode (`guest_seats_allowed`) |
| `/docs`, `/redoc`, `/openapi.json` | not hosted |

## Local demo and dev sign-in

When Supabase is not configured in the frontend (`VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` missing or placeholder), the auth modal falls back to a **local demo user** stored in `localStorage`. Its requests carry an unsigned `alg: none` token containing `sub` and an `exp` an hour ahead (no email), rebuilt on each request; the backend accepts it only under the dev-auth rule above.

On top of that, the Vite dev server (and only it, never a production build or Vitest) signs in a throwaway `Dev xxxx` player automatically, once per browser profile, so a local run can host and join immediately. Each browser profile or incognito window gets its own id, so two windows are two different players holding their own seats. `VITE_DEV_LOGIN=0` (the launcher's `--no-dev-login`) disables it to test the signed-out experience. See [Local Demo Sign-In](../guides/development.md#local-demo-sign-in).

With Supabase configured, sign-in is real Supabase Auth (email/password, magic link, OAuth, passkeys), and the session's access token becomes the Bearer token.

Hosted Supabase Auth sends its emails (magic link, password reset, confirmation, email change) through Amazon SES SMTP from `mail.traitoro.us`, never the built-in testing mailer, whose project-wide hourly cap would refuse real players with 429. The deploy job sets this from `scripts/configure_supabase_auth_smtp.py`, along with the project-wide hourly limit and the per-address cooldown (values in the [deployment guide](../guides/google-cloud-deployment.md#auth-emails-through-amazon-ses-smtp)). Local `--full` runs send them to Mailpit instead (`[local_smtp]` in `supabase/config.toml`).

## Passkeys

Passkeys use Supabase Auth's built-in WebAuthn support (beta). A passkey sign-in ends in an ordinary Supabase session, so the backend verifies its token like any other and has no passkey code of its own.

- **Adding one needs a session.** A player signs up and in the usual way, then adds a passkey under **Account Settings → Passkeys** (`components/auth/PasskeysSection.tsx`), where they can also rename or remove one. Email sign-in stays available, so a lost device never locks an account.
- **Signing in.** The auth modal has a **Sign in with a passkey** button. On the Sign In and Magic Link tabs it also offers saved passkeys in the email field's autofill (WebAuthn conditional UI, `components/auth/useConditionalPasskey.ts`). Supabase helpers live in `frontend/src/lib/passkeys.ts`.
- **Dashboard settings.** Passkeys are switched on under Supabase **Authentication → Passkeys**, with relying party ID `traitoro.us` and allowed origin `https://traitoro.us`. Add every other origin the site is served from (for example `https://www.traitoro.us`). When hosted with `PUBLIC_APP_URL` set to an HTTPS apex origin (e.g. `https://traitoro.us`), `CanonicalHostMiddleware` (`backend/security/canonical_host.py`) also permanently redirects `www.<apex>` to that apex origin (`301` for `GET`/`HEAD`, `308` for other methods) so passkeys, OAuth callbacks, and `localStorage` sessions stay on one origin.
- **Only on the relying party's domain.** Browsers refuse a passkey ceremony on any host outside the RP ID, so passkeys do not work on `localhost` or a Cloud Run `*.run.app` URL against the production project; the modal says so instead of failing silently. To test locally, point `frontend/.env` at a separate Supabase project whose RP ID is `localhost` and whose origin is `http://localhost:5173`.
- **Hidden in local demo auth.** Without Supabase (or in a browser without WebAuthn) `passkeysSupported()` is false and no passkey UI appears.

## Profiles and display names

A player's public name is a **profile** (`public.profiles` keyed by UUID), completely separate from their private email. Email local-parts (`email.split("@")[0]`) and `@` characters in usernames are rejected across the database trigger (`handle_new_user`), backend API, and frontend forms. New users without a valid `display_name` get a unique generated one (`"Envoy 4821"`, `generate_display_name()`) and are prompted immediately upon sign-up or first sign-in to choose a public username.

Names are unique, ignoring case and spacing (`idx_profiles_display_name_unique`), because a username can stand in for an email at sign-in. Plain `"Envoy"` is only the stand-in for a name that is not known: no account may take it, and it never signs anyone in.

Changing a name through the account profile endpoint (`PATCH /api/account/profile`) writes it to the in-memory `PROFILE_NAMES` map and upserts it into `public.profiles`, then broadcasts updated views for all games the user participates in, created, or acted on as admin. Centralized helpers in `backend/storage/profiles.py` (`resolve_display_name`, `resolve_participant_name`, `resolve_host_name`, `resolve_actor_name`, `ensure_profile_loaded`) resolve every registered UUID user strictly from `PROFILE_NAMES[user_id]` (defaulting to `"Envoy"` if missing), ignoring client-supplied or denormalized names. The lobby sync refreshes `PROFILE_NAMES` from the database on a short TTL (60 s), and `hydrate_summary_profiles` resolves each participant's `display_name` through `resolve_participant_name`.

## Seat ownership

A seat is a participant entry (`user_id`, `display_name`, `power`) keyed by power in the match summary.

- **Claiming** uses the token's `user_id` when present (`resolve_seat_user`); without one, and only in local mode, the request's `user_id` is used, which is what makes a *guest seat*. A token-less request naming an account (UUID) id is refused with 401. A caller cannot take two seats in the same match.
- **Holding** is judged by `caller_holds_seat`: exact `user_id` match (never email). A registered (UUID) seat can only be commanded with a valid token; a guest seat is open to token-less callers in local mode, and to nobody on a hosted server.
- **Surrendering** needs a claimed seat that the caller holds (403 for an empty seat).
- **Leaving** checks the caller against the seat's holder (403 for someone else's seat, 401 for a UUID seat with no token). A sandbox's creator leaving closes the sandbox.
- **Deleting the account** leaves every live seat the same way and keeps finished seats under `DELETED_ACCOUNT_ID`, which nobody can hold (see [Deleted accounts](#deleted-accounts)).

## Creator and admin

There is no separate admin role in a match: the **creator** is the admin. A caller is the creator when the summary's `creator_id` equals their `user_id` (UUID). Every route asks `security.creator.is_creator`, so the rule is written once; a missing value never matches another missing one. The default demo game and sandboxes are not restricted by `verify_admin_access` (and `DELETE /api/games/{game_id}` allows deleting guest-created matches whose `creator_id` is `guest` only when `guest_seats_allowed()` is `True`, failing closed with `401`/`403` when `creator_id` is missing or empty). Admin routes (turn controls, rollback, board edits, clock) all call `verify_admin_access`. The creator has no override on seats: only a seat's holder orders, clears or finalizes for it, and the host changes the board through the logged admin tools instead. Admin actions store `actor_id` (UUID) in the game's admin log and resolve `actor` dynamically from `PROFILE_NAMES` (defaulting to `"Envoy"`) before leaving the server.

## Private match passcodes

A creator can make a match private with a passcode. The passcode is held in memory (`GAME_PASSCODES`) and persisted with the game; clients only ever see a `has_passcode` flag.

- Viewing, history, press, the game socket and joining all go through the same check. **Seated participants never need the passcode**; everyone else does.
- Comparison is constant-time and a match with no passcode matches nothing.
- **Wrong-guess limit**: wrong passcodes are counted per client address and match. After 10 wrong tries within 10 minutes the client gets 429 on HTTP (or WebSocket close `4429`) until the oldest try ages out, and the check happens *before* comparing, so a right guess cannot be found by continuing. A correct passcode clears the count; a missing one is refused but not counted, so a page that loads a private match before prompting does not burn a try.
- The client address is the **last** entry in `X-Forwarded-For` (the one Cloud Run's front end appends and a client cannot forge), falling back to the peer address.
- Counts live in memory, which is adequate because the service runs one instance.
- **Sign-in and auth-email hardening**: `POST /api/account/login` enforces dual sliding-window buckets—per `(client_ip, identifier)` (10 failures / 10 min, cleared only for that pair on success) and an un-cleared per-IP failure cap (25 failures / 10 min, releasing only the single valid attempt on success). `POST /api/account/magic-link` and `POST /api/account/password-reset` validate `redirect_to` against `FRONTEND_ORIGIN` and `PUBLIC_APP_URL` (comma-separated, plus the request's own `https` `Host` origin when `FRONTEND_ORIGIN` is unset in the documented single-container Cloud Run deployment, and local dev origins only when `is_local_dev()` is true) via `security.redirect`, rejecting mismatches with `400` and omitting invalid values in `storage.supabase_accounts` as defense-in-depth.

```mermaid
sequenceDiagram
    participant P as Player
    participant API as API or socket
    participant PC as Passcode check
    P->>API: view or join private match (passcode)
    alt caller holds a seat
        API-->>P: allowed
    else
        API->>PC: check_passcode(game, passcode, client)
        alt 10 wrong tries in 10 minutes
            PC-->>P: 429 / close 4429
        else wrong or missing
            PC-->>P: 403 / close 4403
        else correct
            PC-->>P: allowed, count cleared
        end
    end
```

## PII stripping

User emails are never stored in game or admin blobs and never returned to any client. The backend reads one from Supabase Auth only to sign in by username and to send a turn email:

- `GameParticipant` and `AuthUser` carry no `email` field; legacy `email` keys in DB JSONB are ignored on read and dropped on save (seats are written by `serialize_participant_for_rpc`) and by migration.
- `created_by` is never persisted (`save_game_to_db` has no column for it), and UUID `display_name` / `admin_log.actor` values are stripped from persisted state/history (`_serialize_state_for_db`).
- `sanitize_summary_for_viewer` resolves participant `display_name` (`resolve_participant_name`) and `created_by` (`resolve_host_name`) from `PROFILE_NAMES` by UUID (falling back to `"Envoy"` or `"Unknown host"`), and drops `board` except in `GET /api/games/mine`.
- `sanitize_admin_log` resolves `actor` from `actor_id` via `PROFILE_NAMES` (stripping `actor_id` and scrubbing legacy email actors to `"Envoy"`), and filters `acknowledged_by` to the viewer's own `user_id` and nameless tokens. Passcodes are never serialized to clients, only `has_passcode`.
- Turn emails (`storage/notifications.load_confirmed_email`) read the address with the service role key just before sending, hand it to Amazon SES and keep it nowhere: not in `profiles` (readable by everyone), not in game JSON, not in logs. The unsubscribe link carries a random `notification_settings.unsubscribe_token`, never a user id ([Turn Emails](../features/notifications-and-sound.md#turn-emails)).

## Deleted accounts

A player deletes their own account with `DELETE /api/account` ([Account Deletion](../features/account-deletion.md)); the target is the token's `user_id`, never anything in the request. Two identity rules follow:

- **Revoked tokens.** Deleting the Supabase Auth user does not invalidate tokens already issued, which stay validly signed until they expire. `get_current_user` therefore refuses any `user_id` in `DELETED_ACCOUNT_IDS` with 401, here, on every HTTP route and on the game socket. Because process memory is lost on restart or Cloud Run scale-to-zero (#858), when persistence is enabled a UUID `user_id` missing from both `DELETED_ACCOUNT_IDS` and the short-lived active-account cache (`ACTIVE_ACCOUNT_TTL_SECONDS`) is verified against Supabase Auth (`auth_user_exists`): a `404` records the id in `DELETED_ACCOUNT_IDS` and refuses the token with 401, while a transient Auth error fails closed with 503.
- **The deleted-account seat.** A finished game keeps a deleted player's seat under `DELETED_ACCOUNT_ID` (`domain/ids.py`), shown as "Former envoy". It names no account, so `names_an_account` puts it with account ids: no token-less caller may claim it or act for it (`resolve_seat_user`, `caller_holds_seat`, `require_seat_holder`, `verify_power_authorization`), and no token can carry it as its `sub`. In `game_participants` the row has `user_id` and `guest_id` both null, which `_decode_normalized_participants` reads back as that id.

## Related docs

- [Account Deletion](../features/account-deletion.md)

- [Secrecy and Authorization](secrecy-and-authorization.md)
- [Database Setup and Row-Level Security](database.md)
- [Service Interactions](service-interactions.md)
- [System Overview](system-overview.md)
