-- Migration: 20261206000000_game_results.sql
-- Issue #492 (PR 2): a finished multiplayer game's statistics record.
--
-- A record is written once, when a game is won, by `record_game_result` (delete then insert, in
-- one transaction, so re-recording a game never counts it twice). It is removed with a plain
-- PostgREST DELETE whenever the game loses its winner (admin rollback, scenario reset).
--
-- Records outlive their game: deleting the game sets `game_id` to NULL and keeps the numbers.
-- Nothing here holds a user id, an email or a display name.
--
-- Re-runnable: CI applies every migration twice and deploy re-applies them all.

create table if not exists public.game_results (
  id bigint generated always as identity primary key,
  game_id uuid unique references public.multiplayer_games(id) on delete set null,
  room_code text not null check (room_code ~ '^[a-zA-Z0-9_-]{1,64}$'),
  map_id text not null check (map_id ~ '^[a-z0-9_-]{1,64}$'),
  is_private boolean not null default false,
  outcome text not null default 'solo' check (outcome in ('solo', 'draw')),
  winner text check (winner is null or winner ~ '^[A-Z][A-Z0-9_]{1,31}$'),
  seat_count smallint not null default 0 check (seat_count >= 0),
  phase_count integer not null default 0 check (phase_count >= 0),
  movement_turns integer not null default 0 check (movement_turns >= 0),
  start_year smallint not null,
  end_year smallint not null,
  end_season text not null check (end_season ~ '^[A-Za-z][A-Za-z0-9_]{0,31}$'),
  completed_at timestamp with time zone not null,
  recorded_at timestamp with time zone not null default timezone('utc'::text, now()),
  record_version integer not null check (record_version >= 1),
  province_stats jsonb not null default '{}'::jsonb check (jsonb_typeof(province_stats) = 'object'),
  -- The War Ledger with no player names and no press counts.
  ledger jsonb not null check (jsonb_typeof(ledger) = 'object')
);

-- The ledger is stored anonymous: a player's name is added only when it is read.
alter table public.game_results
  drop constraint if exists game_results_ledger_anonymous_check,
  add constraint game_results_ledger_anonymous_check
    check (ledger::text !~ '"player_name": "');

create index if not exists idx_game_results_map_completed
  on public.game_results (map_id, completed_at desc);

create table if not exists public.game_power_results (
  result_id bigint not null references public.game_results(id) on delete cascade,
  power text not null check (power ~ '^[A-Z][A-Z0-9_]{1,31}$'),
  outcome text not null check (outcome in ('solo', 'survived', 'eliminated', 'surrendered')),
  seated boolean not null default false,
  eliminated_year smallint,
  final_scs smallint not null default 0 check (final_scs >= 0),
  peak_scs smallint not null default 0 check (peak_scs >= 0),
  scs_captured integer not null default 0 check (scs_captured >= 0),
  scs_lost integer not null default 0 check (scs_lost >= 0),
  units_built integer not null default 0 check (units_built >= 0),
  units_destroyed integer not null default 0 check (units_destroyed >= 0),
  enemies_dislodged integer not null default 0 check (enemies_dislodged >= 0),
  supports_given integer not null default 0 check (supports_given >= 0),
  supports_received integer not null default 0 check (supports_received >= 0),
  moves_succeeded integer not null default 0 check (moves_succeeded >= 0),
  moves_bounced integer not null default 0 check (moves_bounced >= 0),
  orders_total integer not null default 0 check (orders_total >= 0),
  orders_explicit integer not null default 0 check (orders_explicit >= 0),
  -- Sorted first-turn orders joined with ';'; empty when the power gave no explicit order.
  opening_orders text not null default '',
  fall_orders text not null default '',
  -- Explicit moves keyed by season initial, e.g. {"S|A PAR - BUR": 2}.
  move_counts jsonb not null default '{}'::jsonb check (jsonb_typeof(move_counts) = 'object'),
  support_to jsonb not null default '{}'::jsonb check (jsonb_typeof(support_to) = 'object'),
  attacks_on jsonb not null default '{}'::jsonb check (jsonb_typeof(attacks_on) = 'object'),
  primary key (result_id, power)
);

-- ---------------------------------------------------------------------------
-- RLS: only the backend (service role) reads or writes either table.
-- ---------------------------------------------------------------------------

alter table public.game_results enable row level security;
alter table public.game_power_results enable row level security;

drop policy if exists "Only service role can select game_results" on public.game_results;
create policy "Only service role can select game_results"
  on public.game_results for select to service_role using (true);

drop policy if exists "Only service role can insert game_results" on public.game_results;
create policy "Only service role can insert game_results"
  on public.game_results for insert to service_role with check (true);

drop policy if exists "Only service role can update game_results" on public.game_results;
create policy "Only service role can update game_results"
  on public.game_results for update to service_role using (true) with check (true);

drop policy if exists "Only service role can delete game_results" on public.game_results;
create policy "Only service role can delete game_results"
  on public.game_results for delete to service_role using (true);

drop policy if exists "Only service role can select game_power_results" on public.game_power_results;
create policy "Only service role can select game_power_results"
  on public.game_power_results for select to service_role using (true);

drop policy if exists "Only service role can insert game_power_results" on public.game_power_results;
create policy "Only service role can insert game_power_results"
  on public.game_power_results for insert to service_role with check (true);

drop policy if exists "Only service role can update game_power_results" on public.game_power_results;
create policy "Only service role can update game_power_results"
  on public.game_power_results for update to service_role using (true) with check (true);

drop policy if exists "Only service role can delete game_power_results" on public.game_power_results;
create policy "Only service role can delete game_power_results"
  on public.game_power_results for delete to service_role using (true);

grant select, insert, update, delete on table public.game_results to service_role;
grant select, insert, update, delete on table public.game_power_results to service_role;

-- ---------------------------------------------------------------------------
-- record_game_result: replace a game's record with a new one, atomically.
-- ---------------------------------------------------------------------------

create or replace function public.record_game_result(
  p_game_id uuid,
  p_result jsonb,
  p_powers jsonb
)
returns bigint
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_id bigint;
begin
  if p_game_id is null then
    raise exception 'record_game_result: p_game_id is required';
  end if;
  if jsonb_typeof(p_result) is distinct from 'object' then
    raise exception 'record_game_result: p_result must be a JSON object';
  end if;
  if p_powers is not null and jsonb_typeof(p_powers) <> 'array' then
    raise exception 'record_game_result: p_powers must be a JSON array';
  end if;

  -- Serialize concurrent recordings of one game, so the second never trips the unique key.
  perform 1 from public.multiplayer_games where id = p_game_id for update;

  delete from public.game_results where game_id = p_game_id;

  insert into public.game_results (
    game_id, room_code, map_id, is_private, outcome, winner, seat_count, phase_count,
    movement_turns, start_year, end_year, end_season, completed_at, record_version,
    province_stats, ledger
  )
  select
    p_game_id,
    r.room_code,
    r.map_id,
    coalesce(r.is_private, false),
    coalesce(r.outcome, 'solo'),
    r.winner,
    coalesce(r.seat_count, 0),
    coalesce(r.phase_count, 0),
    coalesce(r.movement_turns, 0),
    r.start_year,
    r.end_year,
    r.end_season,
    r.completed_at,
    r.record_version,
    coalesce(r.province_stats, '{}'::jsonb),
    r.ledger
  from jsonb_to_record(p_result) as r(
    room_code text,
    map_id text,
    is_private boolean,
    outcome text,
    winner text,
    seat_count smallint,
    phase_count integer,
    movement_turns integer,
    start_year smallint,
    end_year smallint,
    end_season text,
    completed_at timestamp with time zone,
    record_version integer,
    province_stats jsonb,
    ledger jsonb
  )
  returning id into v_id;

  insert into public.game_power_results (
    result_id, power, outcome, seated, eliminated_year, final_scs, peak_scs, scs_captured,
    scs_lost, units_built, units_destroyed, enemies_dislodged, supports_given,
    supports_received, moves_succeeded, moves_bounced, orders_total, orders_explicit,
    opening_orders, fall_orders, move_counts, support_to, attacks_on
  )
  select
    v_id,
    p.power,
    p.outcome,
    coalesce(p.seated, false),
    p.eliminated_year,
    coalesce(p.final_scs, 0),
    coalesce(p.peak_scs, 0),
    coalesce(p.scs_captured, 0),
    coalesce(p.scs_lost, 0),
    coalesce(p.units_built, 0),
    coalesce(p.units_destroyed, 0),
    coalesce(p.enemies_dislodged, 0),
    coalesce(p.supports_given, 0),
    coalesce(p.supports_received, 0),
    coalesce(p.moves_succeeded, 0),
    coalesce(p.moves_bounced, 0),
    coalesce(p.orders_total, 0),
    coalesce(p.orders_explicit, 0),
    coalesce(p.opening_orders, ''),
    coalesce(p.fall_orders, ''),
    coalesce(p.move_counts, '{}'::jsonb),
    coalesce(p.support_to, '{}'::jsonb),
    coalesce(p.attacks_on, '{}'::jsonb)
  from jsonb_to_recordset(coalesce(p_powers, '[]'::jsonb)) as p(
    power text,
    outcome text,
    seated boolean,
    eliminated_year smallint,
    final_scs smallint,
    peak_scs smallint,
    scs_captured integer,
    scs_lost integer,
    units_built integer,
    units_destroyed integer,
    enemies_dislodged integer,
    supports_given integer,
    supports_received integer,
    moves_succeeded integer,
    moves_bounced integer,
    orders_total integer,
    orders_explicit integer,
    opening_orders text,
    fall_orders text,
    move_counts jsonb,
    support_to jsonb,
    attacks_on jsonb
  );

  return v_id;
end;
$$;

revoke all on function public.record_game_result(uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.record_game_result(uuid, jsonb, jsonb) to service_role;

notify pgrst, 'reload schema';
