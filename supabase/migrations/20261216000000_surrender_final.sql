-- Migration: 20261216000000_surrender_final.sql
-- Issue #797: Surrender is final — seat is freed, player is barred unless host lifts ban.
--
-- Adds `ban_lifted_at` on `public.game_participants`, a partial index for surrendered rows,
-- backfills any existing surrendered-and-staying rows (`surrendered = true and left_at is null`)
-- so their seats are freed and they count as barred, and extends `sync_game_participants`
-- (keeping its 4-argument signature) to persist surrendered-and-out history rows
-- (`is_surrendered_history = true` in `p_seats`).
--
-- Re-runnable: CI applies every migration twice and deploy re-applies them all.

alter table public.game_participants
  add column if not exists ban_lifted_at timestamp with time zone;

create index if not exists idx_game_participants_surrendered
  on public.game_participants (game_id, user_id)
  where surrendered = true;

-- Backfill any legacy surrendered-and-staying rows so they are soft-left and count as barred.
update public.game_participants
set
  left_at = coalesce(surrendered_at, timezone('utc'::text, now())),
  surrendered_at = coalesce(surrendered_at, timezone('utc'::text, now())),
  is_finalized = false
where surrendered = true
  and left_at is null;

update public.game_participants
set surrendered_at = coalesce(left_at, timezone('utc'::text, now()))
where surrendered = true
  and surrendered_at is null;

create or replace function public.sync_game_participants(
  p_game_id uuid,
  p_seats jsonb,
  p_surrendered_powers text[] default '{}',
  p_phase_index integer default 0
)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_now timestamp with time zone := timezone('utc'::text, now());
  v_phase_idx integer := greatest(coalesce(p_phase_index, 0), 0);
  v_surrendered text[] := coalesce(p_surrendered_powers, '{}');
begin
  -- 1. Soft-leave any active seat whose power was vacated or whose occupant changed.
  update public.game_participants gp
  set
    left_at = v_now,
    left_phase_index = v_phase_idx,
    is_finalized = false,
    surrendered = gp.surrendered or (gp.power = any(v_surrendered)),
    surrendered_at = case
      when gp.surrendered or (gp.power = any(v_surrendered))
      then coalesce(gp.surrendered_at, v_now)
      else gp.surrendered_at
    end
  where gp.game_id = p_game_id
    and gp.left_at is null
    and not exists (
      select 1
      from jsonb_to_recordset(coalesce(p_seats, '[]'::jsonb)) as d(
        power text,
        user_id uuid,
        guest_id text,
        guest_display_name text,
        joined_at timestamp with time zone,
        surrendered boolean,
        surrendered_at timestamp with time zone,
        ban_lifted_at timestamp with time zone,
        game_over_seen_at timestamp with time zone,
        hidden_at timestamp with time zone,
        is_finalized boolean,
        is_surrendered_history boolean
      )
      where coalesce(d.is_surrendered_history, false) = false
        and d.power = gp.power
        and d.user_id is not distinct from gp.user_id
        and d.guest_id is not distinct from gp.guest_id
    );

  -- 2. Update remaining active seats in place.
  update public.game_participants gp
  set
    guest_display_name = case when gp.user_id is null then d.guest_display_name else null end,
    surrendered = coalesce(d.surrendered, false),
    surrendered_at = d.surrendered_at,
    ban_lifted_at = d.ban_lifted_at,
    game_over_seen_at = d.game_over_seen_at,
    hidden_at = d.hidden_at,
    is_finalized = coalesce(d.is_finalized, false)
  from jsonb_to_recordset(coalesce(p_seats, '[]'::jsonb)) as d(
    power text,
    user_id uuid,
    guest_id text,
    guest_display_name text,
    joined_at timestamp with time zone,
    surrendered boolean,
    surrendered_at timestamp with time zone,
    ban_lifted_at timestamp with time zone,
    game_over_seen_at timestamp with time zone,
    hidden_at timestamp with time zone,
    is_finalized boolean,
    is_surrendered_history boolean
  )
  where coalesce(d.is_surrendered_history, false) = false
    and gp.game_id = p_game_id
    and gp.left_at is null
    and gp.power = d.power
    and gp.user_id is not distinct from d.user_id
    and gp.guest_id is not distinct from d.guest_id;

  -- 3. Insert newly claimed seats.
  insert into public.game_participants (
    game_id,
    power,
    user_id,
    guest_id,
    guest_display_name,
    joined_at,
    left_at,
    joined_phase_index,
    left_phase_index,
    surrendered,
    surrendered_at,
    ban_lifted_at,
    game_over_seen_at,
    hidden_at,
    is_finalized
  )
  select
    p_game_id,
    d.power,
    d.user_id,
    d.guest_id,
    case when d.user_id is null then d.guest_display_name else null end,
    coalesce(d.joined_at, v_now),
    null,
    v_phase_idx,
    null,
    coalesce(d.surrendered, false),
    d.surrendered_at,
    d.ban_lifted_at,
    d.game_over_seen_at,
    d.hidden_at,
    coalesce(d.is_finalized, false)
  from jsonb_to_recordset(coalesce(p_seats, '[]'::jsonb)) as d(
    power text,
    user_id uuid,
    guest_id text,
    guest_display_name text,
    joined_at timestamp with time zone,
    surrendered boolean,
    surrendered_at timestamp with time zone,
    ban_lifted_at timestamp with time zone,
    game_over_seen_at timestamp with time zone,
    hidden_at timestamp with time zone,
    is_finalized boolean,
    is_surrendered_history boolean
  )
  where coalesce(d.is_surrendered_history, false) = false
    and not exists (
      select 1
      from public.game_participants gp
      where gp.game_id = p_game_id
        and gp.power = d.power
        and gp.left_at is null
    );

  -- 4. Sync surrendered-and-out participant history (surrender timestamps and host ban lifts).
  update public.game_participants gp
  set
    surrendered = true,
    surrendered_at = coalesce(d.surrendered_at, gp.surrendered_at, v_now),
    ban_lifted_at = d.ban_lifted_at
  from jsonb_to_recordset(coalesce(p_seats, '[]'::jsonb)) as d(
    power text,
    user_id uuid,
    guest_id text,
    guest_display_name text,
    joined_at timestamp with time zone,
    surrendered boolean,
    surrendered_at timestamp with time zone,
    ban_lifted_at timestamp with time zone,
    game_over_seen_at timestamp with time zone,
    hidden_at timestamp with time zone,
    is_finalized boolean,
    is_surrendered_history boolean
  )
  where coalesce(d.is_surrendered_history, false) = true
    and gp.game_id = p_game_id
    and gp.left_at is not null
    and gp.power = d.power
    and gp.user_id is not distinct from d.user_id
    and gp.guest_id is not distinct from d.guest_id;

  insert into public.game_participants (
    game_id,
    power,
    user_id,
    guest_id,
    guest_display_name,
    joined_at,
    left_at,
    joined_phase_index,
    left_phase_index,
    surrendered,
    surrendered_at,
    ban_lifted_at,
    game_over_seen_at,
    hidden_at,
    is_finalized
  )
  select
    p_game_id,
    d.power,
    d.user_id,
    d.guest_id,
    case when d.user_id is null then d.guest_display_name else null end,
    coalesce(d.joined_at, v_now),
    coalesce(d.surrendered_at, v_now),
    v_phase_idx,
    v_phase_idx,
    true,
    coalesce(d.surrendered_at, v_now),
    d.ban_lifted_at,
    d.game_over_seen_at,
    d.hidden_at,
    false
  from jsonb_to_recordset(coalesce(p_seats, '[]'::jsonb)) as d(
    power text,
    user_id uuid,
    guest_id text,
    guest_display_name text,
    joined_at timestamp with time zone,
    surrendered boolean,
    surrendered_at timestamp with time zone,
    ban_lifted_at timestamp with time zone,
    game_over_seen_at timestamp with time zone,
    hidden_at timestamp with time zone,
    is_finalized boolean,
    is_surrendered_history boolean
  )
  where coalesce(d.is_surrendered_history, false) = true
    and not exists (
      select 1
      from public.game_participants gp
      where gp.game_id = p_game_id
        and gp.left_at is not null
        and gp.power = d.power
        and gp.user_id is not distinct from d.user_id
        and gp.guest_id is not distinct from d.guest_id
    );
end;
$$;

revoke all on function public.sync_game_participants(uuid, jsonb, text[], integer) from public, anon, authenticated;
grant execute on function public.sync_game_participants(uuid, jsonb, text[], integer) to service_role;
