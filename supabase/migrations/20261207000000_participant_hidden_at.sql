-- Migration: 20261207000000_participant_hidden_at.sql
-- Issue #527: leaving a finished game hides it from that player instead of deleting it.
--
-- `game_participants.hidden_at` is stamped when a player leaves a game that has a winner. The
-- seat stays active (`left_at` is null), so the game keeps counting in that player's history and
-- career stats and is never deleted when its last player leaves; it only drops out of their
-- "My games" list. `sync_game_participants` now carries the column with the other seat fields.
--
-- Re-runnable: CI applies every migration twice and deploy re-applies them all.

alter table public.game_participants
  add column if not exists hidden_at timestamp with time zone;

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
        game_over_seen_at timestamp with time zone,
        hidden_at timestamp with time zone,
        is_finalized boolean
      )
      where d.power = gp.power
        and d.user_id is not distinct from gp.user_id
        and d.guest_id is not distinct from gp.guest_id
    );

  -- 2. Update remaining active seats in place.
  update public.game_participants gp
  set
    guest_display_name = case when gp.user_id is null then d.guest_display_name else null end,
    surrendered = coalesce(d.surrendered, false),
    surrendered_at = d.surrendered_at,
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
    game_over_seen_at timestamp with time zone,
    hidden_at timestamp with time zone,
    is_finalized boolean
  )
  where gp.game_id = p_game_id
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
    game_over_seen_at timestamp with time zone,
    hidden_at timestamp with time zone,
    is_finalized boolean
  )
  where not exists (
    select 1
    from public.game_participants gp
    where gp.game_id = p_game_id
      and gp.power = d.power
      and gp.left_at is null
  );
end;
$$;

revoke all on function public.sync_game_participants(uuid, jsonb, text[], integer) from public, anon, authenticated;
grant execute on function public.sync_game_participants(uuid, jsonb, text[], integer) to service_role;
