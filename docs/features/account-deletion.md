# Account Deletion

A signed-in player can delete their own account from **Account Settings** (#591). The account, its email, display name and portrait go at once, and nobody else's match, history or statistics changes. This page explains what happens to each thing that pointed at the account, the order the server does it in, and the rules that keep it safe.

## Contents

- [The player's side](#the-players-side)
- [What happens to each record](#what-happens-to-each-record)
- [Order of operations](#order-of-operations)
- [Invariants](#invariants)
- [Related docs](#related-docs)

## The player's side

The **Delete Account** card sits at the bottom of Account Settings (`components/auth/DeleteAccountSection.tsx`). Its button opens a panel that says what will happen to the player's games, and the final **Delete My Account** button only wakes up once they type `DELETE`. On success the browser:

1. drops the session locally (`forgetLocalSession`: Supabase `signOut({ scope: 'local' })` and the local demo user, since the token names an account that no longer exists),
2. clears the account's browser storage (`clearAccountStorage`: the press read marks of its seats), leaving device settings such as display settings and sidebar widths alone,
3. returns to the lobby in Guest Mode with the toast "Your account has been deleted." (`useBoardExits.handleAccountDeleted`).

On failure the panel shows the server's message and the account remains active so the player can try again.

## What happens to each record

| Record | What happens | Done by |
| :--- | :--- | :--- |
| Supabase Auth user (email, OAuth identity, passkeys) | Deleted | `DELETE /auth/v1/admin/users/{id}` with the service role key |
| `public.profiles` (display name, portrait) | Deleted | `on delete cascade` |
| Seat in a match still being played | Removed; the power is put into civil disorder and added to `surrendered_powers` exactly as if the player left (holds, no builds, dropped from any draw proposal), and the match carries on or resolves if everyone left is ready. A match left with no players is deleted, as leaving does | `services.account_deletion` with `seat_vacancy.vacate_seat_mid_match` |
| Seat in a finished game | Kept, so the game's history and every player's career stats stay whole. In memory its `user_id` becomes `DELETED_ACCOUNT_ID` (shown as "Former envoy"); in the database the row's `user_id` is set null and its `guest_id` is null, which is how the codec recognises it | `on delete set null` + `services.account_deletion` |
| `public.game_bans` (surrender and host bans) | Kept with `user_id`, `banned_by`, and `lifted_by` set null (decoded as `DELETED_ACCOUNT_ID` / "Former envoy"); the row no longer names the account | `on delete set null` + `services.account_deletion` |
| Matches the player hosted | `creator_id` / `host_user_id` cleared; the match has no host from then on | `on delete set null` + `services.account_deletion` |
| Sandboxes the player saved or drafted | Deleted | `delete_game_everywhere` |
| Admin log entries (`actor_id`, `acknowledged_by`) | The id is removed, from memory and from every stored `game_state` | `public.forget_account` + `services.account_deletion` |
| Press | Untouched: messages name powers, never accounts, and anonymous authors stay hidden | — |
| `public.game_results` (finished-game statistics) | Untouched: they hold no user ids | — |
| `public.map_packs.author_id` | Set null | `on delete set null` |

## Order of operations

`forget_account` runs before deleting the Auth user so an unreachable database never leaves a deleted account with orphaned admin-log references. If `forget_account` fails (`503`), nothing was changed. If Auth deletion fails (`502`), the account remains active and its tokens are re-allowed, though admin-log references were already scrubbed.

```mermaid
sequenceDiagram
    participant UI as Account Settings
    participant API as DELETE /api/account
    participant Svc as services.account_deletion
    participant DB as Supabase
    UI->>API: Bearer token (no body)
    API->>Svc: delete_account(token user_id)
    Svc->>DB: games with an active seat or hosted (load_account_game_ids)
    DB-->>Svc: room codes (a failed read: 503, nothing changed)
    Svc->>Svc: load each game into memory
    Svc->>DB: rpc forget_account (failure: 503, nothing changed)
    Svc->>Svc: refuse the account's tokens (DELETED_ACCOUNT_IDS)
    Svc->>DB: Auth admin delete (failure: 502, account stays active, tokens allowed again)
    Svc->>Svc: close_user_sockets(user_id) -> WS 4403
    Note over DB: profiles cascade; seats, bans and host set null
    Svc->>Svc: per game: vacate live seats, keep finished seats, delete owned sandboxes
    Svc->>DB: persist_game for each (memory stays authoritative)
    Svc-->>UI: DeleteAccountResponse
    UI->>UI: drop local session, clear account storage, back to lobby
    Note over API,DB: After restart/scale-to-zero, auth_user_exists() catches deleted JWTs -> 401 (503 on outage)
```

## Invariants

- **Invariant**: Who is deleted comes only from the verified token. `DELETE /api/account` takes no body, and a body naming another user is ignored, so one player can never delete another (`test_one_player_cannot_delete_another_account`).
- **Invariant**: A failed read of the account's games raises `SupabaseUnavailable` and stops the delete (503). It is never taken for an account with no games, which would leave its live seats holding powers nobody can order.
- **Invariant**: A deleted account's token stays validly signed until it expires, so `get_current_user` refuses an id in `DELETED_ACCOUNT_IDS` (401). Immediately after Auth deletion succeeds, `delete_account` also calls `manager.close_user_sockets(user_id)` to close any already-open game sockets with `4403`, and future broadcasts and WS `refresh` checks re-verify `socket_has_access` (filtering `DELETED_ACCOUNT_IDS` in `notify_accounts` as well). When persistence is enabled, any UUID `user_id` missing from both `DELETED_ACCOUNT_IDS` and the short-lived active-account cache (`ACTIVE_ACCOUNT_TTL_SECONDS`) is checked against Supabase Auth (`auth_user_exists`) so revocation survives restarts and Cloud Run scale-to-zero (#858); `404` caches the deletion and returns 401, and a transient Auth failure fails closed with 503.
- **Invariant**: `DELETED_ACCOUNT_ID` names no account. A seat with it can be held by nobody: `names_an_account` makes `resolve_seat_user`, `caller_holds_seat`, `require_seat_holder` and `verify_power_authorization` treat it like an account id, so a guest cannot claim it in local mode either, and a dev token whose `sub` is that id is refused.
- **Invariant**: A seat row or `game_bans` row with both `user_id` and `guest_id` null represents a deleted account. `game_bans` must not carry a `CHECK (user_id is not null or guest_id is not null)` constraint, or `on delete set null` will block `DELETE FROM auth.users` (#852). `serialize_participant_for_rpc` writes `DELETED_ACCOUNT_ID` back that way, so `sync_game_participants` matches the existing row instead of replacing it.

## Related docs

- [Privacy Policy Page](privacy-policy.md)
- [Terms of Service](terms-of-service.md)
- [Identity and Auth](../architecture/identity-and-auth.md)
- [API Reference: `DELETE /api/account`](../backend/api-reference.md#delete-apiaccount)
