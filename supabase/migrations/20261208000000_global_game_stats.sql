-- Migration: 20261208000000_global_game_stats.sql
-- Issue #536 (#492 part 3): the sums behind the public Statistics page.
--
-- `global_game_stats(p_map_id)` adds up every stored record on one map and returns raw grouped
-- sums as JSON. The backend (`engine/global_stats.shape_global_stats`) turns them into rates and
-- top-N lists and hides any row built from fewer than 3 games. Only the service role may call it.
--
-- Shape (every count is a JSON number):
--   totals:    {games, phases, movement_turns, years, orders}
--   powers:    [{power, games, solos, survived, eliminated, surrendered, final_scs, peak_scs,
--                scs_captured, eliminated_years, eliminated_count, years}]
--   openings:  [{power, orders, games, solos, final_scs}]            (non-empty openings only)
--   moves:     [{power, move, count, games}]                         (from move_counts)
--   provinces: [{province, bounces, captures, dislodgements, games}] (from province_stats)
--   supports:  [{from_power, to_power, count, games}]                (from support_to)
--   attacks:   [{from_power, to_power, count, games}]                (from attacks_on)
--
-- Re-runnable: CI applies every migration twice and deploy re-applies them all.

create or replace function public.global_game_stats(p_map_id text)
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  with r as (
    select
      id,
      phase_count,
      movement_turns,
      (end_year - start_year) as years,
      province_stats
    from public.game_results
    where map_id = p_map_id
  ),
  pr as (
    select p.*, r.years
    from public.game_power_results p
    join r on r.id = p.result_id
  )
  select jsonb_build_object(
    'totals', (
      select jsonb_build_object(
        'games', count(*),
        'phases', coalesce(sum(r.phase_count), 0),
        'movement_turns', coalesce(sum(r.movement_turns), 0),
        'years', coalesce(sum(r.years), 0),
        'orders', (select coalesce(sum(pr.orders_total), 0) from pr)
      )
      from r
    ),
    'powers', (
      select coalesce(jsonb_agg(to_jsonb(x) order by x.power), '[]'::jsonb)
      from (
        select
          pr.power,
          count(*) as games,
          count(*) filter (where pr.outcome = 'solo') as solos,
          count(*) filter (where pr.outcome = 'survived') as survived,
          count(*) filter (where pr.outcome = 'eliminated') as eliminated,
          count(*) filter (where pr.outcome = 'surrendered') as surrendered,
          coalesce(sum(pr.final_scs), 0) as final_scs,
          coalesce(sum(pr.peak_scs), 0) as peak_scs,
          coalesce(sum(pr.scs_captured), 0) as scs_captured,
          coalesce(sum(pr.eliminated_year), 0) as eliminated_years,
          count(pr.eliminated_year) as eliminated_count,
          coalesce(sum(pr.years), 0) as years
        from pr
        group by pr.power
      ) x
    ),
    'openings', (
      select coalesce(jsonb_agg(to_jsonb(x) order by x.power, x.orders), '[]'::jsonb)
      from (
        select
          pr.power,
          pr.opening_orders as orders,
          count(*) as games,
          count(*) filter (where pr.outcome = 'solo') as solos,
          coalesce(sum(pr.final_scs), 0) as final_scs
        from pr
        where pr.opening_orders <> ''
        group by pr.power, pr.opening_orders
      ) x
    ),
    'moves', (
      select coalesce(jsonb_agg(to_jsonb(x) order by x.power, x.move), '[]'::jsonb)
      from (
        select
          pr.power,
          m.key as move,
          sum(m.value::bigint) as count,
          count(*) as games
        from pr
        cross join lateral jsonb_each_text(pr.move_counts) as m
        group by pr.power, m.key
      ) x
    ),
    'provinces', (
      select coalesce(jsonb_agg(to_jsonb(x) order by x.province), '[]'::jsonb)
      from (
        select
          s.key as province,
          coalesce(sum((s.value ->> 0)::bigint), 0) as bounces,
          coalesce(sum((s.value ->> 1)::bigint), 0) as captures,
          coalesce(sum((s.value ->> 2)::bigint), 0) as dislodgements,
          count(*) as games
        from r
        cross join lateral jsonb_each(r.province_stats) as s
        group by s.key
      ) x
    ),
    'supports', (
      select coalesce(jsonb_agg(to_jsonb(x) order by x.from_power, x.to_power), '[]'::jsonb)
      from (
        select
          pr.power as from_power,
          s.key as to_power,
          sum(s.value::bigint) as count,
          count(*) as games
        from pr
        cross join lateral jsonb_each_text(pr.support_to) as s
        group by pr.power, s.key
      ) x
    ),
    'attacks', (
      select coalesce(jsonb_agg(to_jsonb(x) order by x.from_power, x.to_power), '[]'::jsonb)
      from (
        select
          pr.power as from_power,
          a.key as to_power,
          sum(a.value::bigint) as count,
          count(*) as games
        from pr
        cross join lateral jsonb_each_text(pr.attacks_on) as a
        group by pr.power, a.key
      ) x
    )
  );
$$;

revoke all on function public.global_game_stats(text) from public, anon, authenticated;
grant execute on function public.global_game_stats(text) to service_role;

notify pgrst, 'reload schema';
