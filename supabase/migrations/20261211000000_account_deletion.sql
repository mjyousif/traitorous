-- Migration: 20261211000000_account_deletion.sql
-- Issue #591: players can delete their own account (`DELETE /api/account`).
--
-- The backend deletes the Supabase Auth user with the service role key. What the database does
-- with everything that pointed at it:
--   * public.profiles                      cascades (the row is deleted).
--   * public.game_participants.user_id     set null. The seat row stays, so a finished game keeps
--                                           its history and every other player's career stats;
--                                           a seat with neither user_id nor guest_id is read back
--                                           as a deleted account's seat. (The backend first puts
--                                           the player's live seats into civil disorder.)
--   * public.multiplayer_games.host_user_id set null.
--   * public.map_packs.author_id            set null (20261202010000).
--   * public.press_*                        hold powers, never user ids: untouched.
--   * public.game_results                   hold no user ids: the anonymised stats stay.
-- The two foreign keys are restated here so this file records the whole contract; both already
-- read `on delete set null`, so re-adding them changes nothing.
--
-- `forget_account` removes the account's id from the admin logs stored inside
-- `multiplayer_games.game_state` (an entry's `actor_id` and its `acknowledged_by` list), which no
-- foreign key reaches. Phase snapshots in `game_phases` never hold an admin log.
--
-- Re-runnable: CI applies every migration twice and deploy re-applies them all.

alter table public.game_participants
  drop constraint if exists game_participants_user_id_fkey,
  add constraint game_participants_user_id_fkey
    foreign key (user_id) references auth.users(id) on delete set null;

alter table public.multiplayer_games
  drop constraint if exists multiplayer_games_host_user_id_fkey,
  add constraint multiplayer_games_host_user_id_fkey
    foreign key (host_user_id) references auth.users(id) on delete set null;

create or replace function public.forget_account(p_user_id uuid)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_id text := p_user_id::text;
begin
  if p_user_id is null then
    return;
  end if;

  update public.multiplayer_games g
  set game_state = jsonb_set(
    g.game_state,
    '{admin_log}',
    coalesce(
      (
        select jsonb_agg(
          case
            when jsonb_typeof(x.entry) <> 'object' then x.entry
            else
              (
                case
                  when x.entry ->> 'actor_id' = v_id
                    then x.entry || jsonb_build_object('actor_id', null, 'actor', '')
                  else x.entry
                end
              )
              || case
                when jsonb_typeof(x.entry -> 'acknowledged_by') = 'array'
                  then jsonb_build_object(
                    'acknowledged_by',
                    coalesce(
                      (
                        select jsonb_agg(t.token order by t.ord)
                        from jsonb_array_elements(x.entry -> 'acknowledged_by')
                          with ordinality as t(token, ord)
                        where t.token <> to_jsonb(v_id)
                      ),
                      '[]'::jsonb
                    )
                  )
                else '{}'::jsonb
              end
          end
          order by x.ord
        )
        from jsonb_array_elements(g.game_state -> 'admin_log') with ordinality as x(entry, ord)
      ),
      '[]'::jsonb
    )
  )
  where jsonb_typeof(g.game_state -> 'admin_log') = 'array'
    and exists (
      select 1
      from jsonb_array_elements(g.game_state -> 'admin_log') as e(entry)
      where e.entry ->> 'actor_id' = v_id
        or (
          jsonb_typeof(e.entry -> 'acknowledged_by') = 'array'
          and e.entry -> 'acknowledged_by' ? v_id
        )
    );
end;
$$;

revoke all on function public.forget_account(uuid) from public, anon, authenticated;
grant execute on function public.forget_account(uuid) to service_role;
