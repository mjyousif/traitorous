-- Migration: 20261216000000_surrender_final.sql
-- Issue #797: Surrender is final — seat is freed, player is barred unless host lifts ban.
--
-- Adds `ban_lifted_at` on `public.game_participants`, a partial index for surrendered rows,
-- backfills any existing surrendered-and-staying rows (`surrendered = true and left_at is null`)
-- so their seats are freed and they count as barred, and adds `sync_surrendered_participants`
-- as a dedicated RPC (keeping `sync_game_participants` untouched for active seats).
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

create or replace function public.sync_surrendered_participants(
  p_game_id uuid,
  p_surrendered jsonb,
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
begin
  -- Update existing soft-left surrendered history rows (surrender timestamps and host ban lifts).
  update public.game_participants gp
  set
    surrendered = true,
    surrendered_at = coalesce(d.surrendered_at, gp.surrendered_at, v_now),
    ban_lifted_at = d.ban_lifted_at
  from jsonb_to_recordset(coalesce(p_surrendered, '[]'::jsonb)) as d(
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
    is_finalized boolean
  )
  where gp.game_id = p_game_id
    and gp.left_at is not null
    and gp.power = d.power
    and gp.user_id is not distinct from d.user_id
    and gp.guest_id is not distinct from d.guest_id;

  -- Insert missing surrendered history rows (e.g. legacy snapshots or direct history sync).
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
  from jsonb_to_recordset(coalesce(p_surrendered, '[]'::jsonb)) as d(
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
    is_finalized boolean
  )
  where not exists (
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

revoke all on function public.sync_surrendered_participants(uuid, jsonb, integer) from public, anon, authenticated;
grant execute on function public.sync_surrendered_participants(uuid, jsonb, integer) to service_role;
