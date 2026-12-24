-- Behavioral assertions run after all supabase/migrations/*.sql have been applied twice.

-- Mirror Supabase's default table grants on profiles, then replay the migrations that narrow them.
grant select, insert, update, delete on public.profiles to anon, authenticated, service_role;
\i supabase/migrations/20261223180000_profiles_backend_only_writes.sql
\i supabase/migrations/20261224120000_profiles_column_grants.sql

-- Browsers read exactly the listed columns, and the backend reads all of them.
do $$
declare
  browser_role text;
  got text[];
begin
  foreach browser_role in array array['anon', 'authenticated'] loop
    select array_agg(attname::text order by attname) into got
    from pg_attribute
    where attrelid = 'public.profiles'::regclass
      and attnum > 0
      and not attisdropped
      and has_column_privilege(browser_role, attrelid, attnum, 'select');
    if got is distinct from array['avatar_url', 'created_at', 'display_name', 'id', 'updated_at'] then
      raise exception 'Unexpected profiles columns readable by %: %', browser_role, got;
    end if;
  end loop;
  if not has_table_privilege('service_role', 'public.profiles', 'select')
    or not has_table_privilege('service_role', 'public.profiles', 'insert')
    or not has_table_privilege('service_role', 'public.profiles', 'update')
    or not has_table_privilege('service_role', 'public.profiles', 'delete')
  then
    raise exception 'Expected the backend to keep full access to profiles';
  end if;
end
$$;

-- Mirror Supabase default table grants so RLS checks below prove RLS (not missing grants) blocks access.
grant select, insert, update, delete on
  public.multiplayer_games,
  public.game_participants,
  public.game_phases,
  public.press_threads,
  public.press_thread_members,
  public.press_messages,
  public.press_read_cursors,
  public.map_packs,
  public.game_results,
  public.game_power_results,
  public.notification_settings,
  public.notifications
to anon, authenticated;

do $$
declare
  u1 uuid := '11111111-1111-1111-1111-111111111111';
  u2 uuid := '22222222-2222-2222-2222-222222222222';
  name1 text;
  name2 text;
  updated_count integer;
begin
  -- 1. OAuth / magic-link user without display_name must get a generated name, never email prefix.
  insert into auth.users (id, email, raw_user_meta_data)
  values (u1, 'real.person@gmail.com', '{"full_name": "Real Person"}'::jsonb);

  select display_name into name1 from public.profiles where id = u1;
  if name1 !~ '^Envoy [0-9]{4,}$' then
    raise exception 'Expected default display_name to be a generated name, got %', name1;
  end if;

  -- 2. User who provided a display_name at signup keeps it.
  insert into auth.users (id, email, raw_user_meta_data)
  values (u2, 'bismarck@example.com', '{"display_name": "Bismarck"}'::jsonb);

  select display_name into name2 from public.profiles where id = u2;
  if name2 is distinct from 'Bismarck' then
    raise exception 'Expected display_name Bismarck, got %', name2;
  end if;

  -- 3. Browsers read public.profiles but never write it: not even their own row.
  perform set_config('request.jwt.claim.sub', u1::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  set local role authenticated;

  if not exists (select 1 from public.profiles where id = u1) then
    raise exception 'Expected profiles to stay readable';
  end if;
  begin
    perform * from public.profiles where id = u1;
    raise exception 'Expected a browser read of every profile column to be denied';
  exception when insufficient_privilege then null;
  end;

  begin
    update public.profiles set display_name = 'Talleyrand' where id = u1;
    raise exception 'Expected a browser update of its own profile to be denied';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.profiles set avatar_url = 'https://example.com/a.png' where id = u1;
    raise exception 'Expected a browser update of its own avatar to be denied';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.profiles (id, display_name) values (u1, 'Talleyrand')
    on conflict (id) do update set display_name = excluded.display_name;
    raise exception 'Expected a browser profile upsert to be denied';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.profiles where id = u1;
    raise exception 'Expected a browser profile delete to be denied';
  exception when insufficient_privilege then null;
  end;

  reset role;

  -- The backend still writes, and avatars are limited to bundled portraits.
  set local role service_role;
  update public.profiles set avatar_url = '/portraits/foch.jpg' where id = u1;
  begin
    update public.profiles set avatar_url = 'https://example.com/a.png' where id = u1;
    raise exception 'Expected profiles_avatar_url_portrait to reject an outside avatar';
  exception when check_violation then null;
  end;
  reset role;

  -- 4. Seed a packed row with canonical status and verify 20261112000002 + email-sanitized profile triggers.
  insert into public.multiplayer_games (room_code, name, host_user_id, status, game_state)
  values (
    'mig_test_norm',
    'Legacy Packed Game',
    u1,
    'waiting',
    jsonb_build_object(
      'state', jsonb_build_object(
        'game_id', 'mig_test_norm',
        'season', 'Spring',
        'year', 1901,
        'phase', 'Movement',
        'units', jsonb_build_array(),
        'orders', jsonb_build_object(),
        'ownership', jsonb_build_object('PAR', 'FRANCE')
      ),
      'summary',
      jsonb_build_object(
        'game_id', 'mig_test_norm',
        'name', 'Legacy Packed Game',
        'status', 'waiting',
        'created_by', 'real.person@gmail.com',
        'created_at', '2026-01-01T00:00:00Z',
        'participants', jsonb_build_object(
          'FRANCE', jsonb_build_object(
            'user_id', u1::text,
            'display_name', 'Real Person',
            'power', 'FRANCE'
          ),
          'ITALY', jsonb_build_object(
            'user_id', 'guest',
            'display_name', 'GuestPlayer',
            'power', 'ITALY'
          )
        )
      )
    )
  );
end
$$;

\i supabase/migrations/20261112000002_normalize_participant_names.sql

do $$
declare
  parts jsonb;
begin
  select game_state -> 'summary' -> 'participants' into parts
  from public.multiplayer_games
  where room_code = 'mig_test_norm';

  if (parts -> 'FRANCE') ? 'display_name' then
    raise exception 'Expected UUID participant display_name to be stripped, got %', parts -> 'FRANCE';
  end if;
  if (parts -> 'ITALY' ->> 'display_name') is distinct from 'GuestPlayer' then
    raise exception 'Expected guest participant display_name to remain GuestPlayer, got %', parts -> 'ITALY';
  end if;

  -- 5. Email-like/invalid display_name metadata must get a generated name and whitespace collapses.
  declare
    u3 uuid := '33333333-3333-3333-3333-333333333333';
    u4 uuid := '44444444-4444-4444-4444-444444444444';
    u5 uuid := '55555555-5555-5555-5555-555555555555';
    u6 uuid := '66666666-6666-6666-6666-666666666666';
    name3 text;
    name4 text;
    name5 text;
    name6 text;
  begin
    insert into auth.users (id, email, raw_user_meta_data)
    values (u3, 'secret.user@example.com', '{"display_name": "secret.user@example.com"}'::jsonb);

    select display_name into name3 from public.profiles where id = u3;
    if name3 !~ '^Envoy [0-9]{4,}$' then
      raise exception 'Expected email display_name metadata to default to a generated name, got %', name3;
    end if;

    insert into auth.users (id, email, raw_user_meta_data)
    values (u4, 'moltke@example.com', '{"display_name": "  Von   Moltke  "}'::jsonb);

    select display_name into name4 from public.profiles where id = u4;
    if name4 is distinct from 'Von Moltke' then
      raise exception 'Expected collapsed whitespace name Von Moltke, got %', name4;
    end if;

    insert into auth.users (id, email, raw_user_meta_data)
    values (u5, 'short@example.com', '{"display_name": "X"}'::jsonb);

    select display_name into name5 from public.profiles where id = u5;
    if name5 !~ '^Envoy [0-9]{4,}$' then
      raise exception 'Expected 1-char display_name metadata to default to a generated name, got %', name5;
    end if;

    insert into auth.users (id, email, raw_user_meta_data)
    values (u6, 'long@example.com', '{"display_name": "ABCDEFGHIJKLMNOPQRSTUVWXYZ"}'::jsonb);

    select display_name into name6 from public.profiles where id = u6;
    if name6 !~ '^Envoy [0-9]{4,}$' then
      raise exception 'Expected >24-char display_name metadata to default to a generated name, got %', name6;
    end if;
  end;
end
$$;

do $$
declare
  u1 uuid := '11111111-1111-1111-1111-111111111111';
begin
  -- 6. CHECK constraint on public.profiles blocks writes with emails or invalid lengths.
  begin
    update public.profiles set display_name = 'victim@example.com' where id = u1;
    raise exception 'Expected profiles_display_name_valid to reject email display_name';
  exception
    when check_violation then
      null;
  end;

  begin
    update public.profiles set display_name = 'A' where id = u1;
    raise exception 'Expected profiles_display_name_valid to reject 1-char display_name';
  exception
    when check_violation then
      null;
  end;

end
$$;

-- A replay over data that predates the avatar rule clears anything that is not a bundled portrait.
alter table public.profiles drop constraint profiles_avatar_url_portrait;

do $$
begin
  insert into auth.users (id, email) values
    ('a7a7a7a7-0000-4000-8000-000000000001', 'outside-avatar@example.com'),
    ('a7a7a7a7-0000-4000-8000-000000000002', 'portrait-avatar@example.com');
  update public.profiles set avatar_url = 'https://example.com/a.png'
  where id = 'a7a7a7a7-0000-4000-8000-000000000001';
  update public.profiles set avatar_url = '/portraits/foch.jpg'
  where id = 'a7a7a7a7-0000-4000-8000-000000000002';
end
$$;

\i supabase/migrations/20261223180000_profiles_backend_only_writes.sql
\i supabase/migrations/20261223180000_profiles_backend_only_writes.sql

do $$
declare
  got text[];
begin
  select array_agg(avatar_url order by id) into got
  from public.profiles where id::text like 'a7a7a7a7-%';
  if got is distinct from array[null, '/portraits/foch.jpg'] then
    raise exception 'Unexpected avatars after the clean-up: %', got;
  end if;
  delete from auth.users where id::text like 'a7a7a7a7-%';
end
$$;

-- 7. Record pg_attribute state on multiplayer_games and verify Phase 2 replay creates zero attnum churn
--    while unwrapping packed game_state rows and dropping legacy columns.
create temp table _phase2_attr_baseline (
  col_count integer not null,
  max_attnum smallint not null
);

insert into _phase2_attr_baseline (col_count, max_attnum)
select count(*)::integer, coalesce(max(attnum), 0)::smallint
from pg_attribute
where attrelid = 'public.multiplayer_games'::regclass and attnum > 0;

\i supabase/migrations/20261105000000_game_state_persistence.sql
\i supabase/migrations/20261113000001_strip_summary_created_by.sql
\i supabase/migrations/20261113000002_game_press.sql
\i supabase/migrations/20261121000000_strip_emails_and_normalize_identities.sql
\i supabase/migrations/20261125000000_normalize_games_phases_press.sql
\i supabase/migrations/20261129000000_drop_legacy_multiplayer_games_columns.sql
-- The replay above brought back an older sign-up trigger.
\i supabase/migrations/20261223190000_unique_display_names.sql

do $$
declare
  base_cnt integer;
  base_max smallint;
  cur_cnt integer;
  cur_max smallint;
  legacy_cols integer;
  g_pack public.multiplayer_games%rowtype;
begin
  select col_count, max_attnum into base_cnt, base_max from _phase2_attr_baseline;
  select count(*)::integer, coalesce(max(attnum), 0)::smallint
  into cur_cnt, cur_max
  from pg_attribute
  where attrelid = 'public.multiplayer_games'::regclass and attnum > 0;

  if cur_cnt <> base_cnt or cur_max <> base_max then
    raise exception 'Expected zero attnum churn on migration replay (before %, % vs after %, %)',
      base_cnt, base_max, cur_cnt, cur_max;
  end if;

  select count(*)::integer into legacy_cols
  from information_schema.columns
  where table_schema = 'public'
    and table_name = 'multiplayer_games'
    and column_name in ('summary', 'history', 'press', 'is_sandbox', 'is_private');
  if legacy_cols <> 0 then
    raise exception 'Expected legacy columns dropped from multiplayer_games, found %', legacy_cols;
  end if;

  select * into g_pack from public.multiplayer_games where room_code = 'mig_test_norm';
  if g_pack.game_state ? 'state' or g_pack.game_state ? 'summary' then
    raise exception 'Expected 20261129000000 to unwrap packed game_state, got %', g_pack.game_state;
  end if;
  if (public.board_preview(g_pack) -> 'ownership' ->> 'PAR') <> 'FRANCE' then
    raise exception 'Expected board_preview on unwrapped game_state to extract PAR -> FRANCE, got %',
      public.board_preview(g_pack);
  end if;
end
$$;

-- 8. Seed normalized fixtures and verify constraints, RPCs, cascades, RLS & indexes.
do $$
declare
  u1 uuid := '11111111-1111-1111-1111-111111111111';
  u2 uuid := '22222222-2222-2222-2222-222222222222';
  u3 uuid := '33333333-3333-3333-3333-333333333333';
  g_full public.multiplayer_games%rowtype;
  g_priv public.multiplayer_games%rowtype;
  g_draft public.multiplayer_games%rowtype;
  g_sbx public.multiplayer_games%rowtype;
  t_pub uuid;
  t_dm uuid;
  t_grp uuid;
  t_other uuid;
  cnt integer;
  p_row jsonb;
  unindexed_fk_count integer;
begin
  delete from public.multiplayer_games
  where room_code in ('mig_test_norm', 'mig_norm_full', 'mig_norm_priv', 'mig_norm_draft', 'mig_norm_sandbox');

  insert into public.multiplayer_games (
    room_code, name, game_type, status, scenario_id, host_user_id, creator_guest_id,
    phase, season, year, current_phase_index, state_revision, passcode,
    deadline, last_moved_at, game_state
  )
  values (
    'mig_norm_full',
    'Full Campaign 35',
    'PUBLIC',
    'active',
    'standard_1901',
    u1,
    null,
    'Movement',
    'Fall',
    1918,
    35,
    42,
    null,
    to_timestamp(1795651200.5),
    '2026-11-25T12:00:00Z'::timestamptz,
    jsonb_build_object(
      'game_id', 'mig_norm_full',
      'season', 'Fall',
      'year', 1918,
      'phase', 'Movement',
      'scenario_id', 'standard_1901',
      'state_revision', 42,
      'units', jsonb_build_array(jsonb_build_object('id', 'FRA_A_PAR', 'power', 'FRANCE', 'unit_type', 'A', 'province', 'PAR', 'is_dislodged', false)),
      'orders', jsonb_build_object(),
      'ownership', jsonb_build_object('PAR', 'FRANCE')
    )
  )
  returning * into g_full;

  insert into public.multiplayer_games (
    room_code, name, game_type, status, host_user_id, phase, season, year, passcode, game_state
  )
  values (
    'mig_norm_priv',
    'Secret Room',
    'PRIVATE',
    'waiting',
    u1,
    'Movement',
    'Spring',
    1901,
    'enigma42',
    jsonb_build_object(
      'game_id', 'mig_norm_priv',
      'season', 'Spring',
      'year', 1901,
      'phase', 'Movement',
      'units', jsonb_build_array(),
      'orders', jsonb_build_object(),
      'ownership', jsonb_build_object()
    )
  )
  returning * into g_priv;

  insert into public.multiplayer_games (
    room_code, name, game_type, status, creator_guest_id, phase, season, year, game_state
  )
  values (
    'mig_norm_draft',
    'Guest Draft',
    'DRAFT',
    'active',
    'guest',
    'Movement',
    'Spring',
    1901,
    jsonb_build_object('game_id', 'mig_norm_draft', 'units', jsonb_build_array(), 'ownership', jsonb_build_object())
  )
  returning * into g_draft;

  insert into public.multiplayer_games (
    room_code, name, game_type, status, host_user_id, phase, season, year, game_state
  )
  values (
    'mig_norm_sandbox',
    'Saved Sandbox',
    'SANDBOX',
    'active',
    u2,
    'Movement',
    'Spring',
    1901,
    jsonb_build_object('game_id', 'mig_norm_sandbox', 'units', jsonb_build_array(), 'ownership', jsonb_build_object())
  )
  returning * into g_sbx;

  -- Narrowed status CHECK rejects legacy 'lobby' and 'in_progress', accepts 'completed'.
  begin
    insert into public.multiplayer_games (room_code, name, status)
    values ('mig_bad_lobby', 'Bad Status', 'lobby');
    raise exception 'Expected multiplayer_games_status_check to reject legacy status lobby';
  exception when check_violation then null;
  end;

  begin
    insert into public.multiplayer_games (room_code, name, status)
    values ('mig_bad_ip', 'Bad Status', 'in_progress');
    raise exception 'Expected multiplayer_games_status_check to reject legacy status in_progress';
  exception when check_violation then null;
  end;

  -- The waiting room's `pregame` status is accepted, and a new row has no removals.
  insert into public.multiplayer_games (room_code, name, status)
  values ('mig_pregame', 'Waiting Room', 'pregame');
  if (select lobby_removals from public.multiplayer_games where room_code = 'mig_pregame') <> '{}'::jsonb then
    raise exception 'Expected lobby_removals to default to an empty object';
  end if;
  begin
    update public.multiplayer_games set lobby_removals = '[]'::jsonb where room_code = 'mig_pregame';
    raise exception 'Expected multiplayer_games_lobby_removals_check to reject a non-object';
  exception when check_violation then null;
  end;
  delete from public.multiplayer_games where room_code = 'mig_pregame';

  if public.has_passcode(g_full) is not false or public.has_passcode(g_priv) is not true then
    raise exception 'Expected has_passcode false/true, got % / %',
      public.has_passcode(g_full), public.has_passcode(g_priv);
  end if;
  if (public.board_preview(g_full) -> 'ownership' ->> 'PAR') <> 'FRANCE' then
    raise exception 'Expected board_preview(g_full) to extract ownership, got %', public.board_preview(g_full);
  end if;

  -- Verify year column is smallint.
  select count(*) into cnt from information_schema.columns
  where table_schema = 'public' and table_name = 'multiplayer_games' and column_name = 'year' and data_type = 'smallint';
  if cnt <> 1 then
    raise exception 'Expected multiplayer_games.year to be smallint';
  end if;

  -- Seed 35 phases into game_phases.snapshot and verify retrieval.
  insert into public.game_phases (game_id, phase_index, year, season, phase, state_revision, snapshot)
  select
    g_full.id,
    i,
    (1901 + (i / 2))::smallint,
    case when i % 2 = 0 then 'Spring' else 'Fall' end,
    'Movement',
    i + 1,
    jsonb_build_object('game_id', 'mig_norm_full', 'units', jsonb_build_array(), 'orders', jsonb_build_object(), 'ownership', jsonb_build_object('PAR', 'FRANCE'))
  from generate_series(0, 34) as i;

  select count(*) into cnt from public.game_phases where game_id = g_full.id;
  if cnt <> 35 then
    raise exception 'Expected 35 game_phases rows, got %', cnt;
  end if;
  select snapshot into p_row from public.game_phases where game_id = g_full.id and phase_index = 5;
  if not (p_row ? 'ownership') then
    raise exception 'Expected phase 5 snapshot JSONB to be readable, got %', p_row;
  end if;

  -- Verify sync_game_participants RPC inserts initial seats, then preserves former player via soft-leave.
  perform public.sync_game_participants(
    g_full.id,
    jsonb_build_array(
      jsonb_build_object('power', 'FRANCE', 'user_id', u1::text, 'is_finalized', true),
      jsonb_build_object('power', 'GERMANY', 'user_id', u2::text, 'is_finalized', false),
      jsonb_build_object('power', 'ITALY', 'guest_id', 'guest', 'guest_display_name', 'GuestIta')
    ),
    '{}'::text[],
    0
  );
  perform public.sync_game_participants(
    g_full.id,
    jsonb_build_array(
      jsonb_build_object('power', 'FRANCE', 'user_id', u1::text, 'is_finalized', true),
      jsonb_build_object('power', 'GERMANY', 'user_id', u3::text, 'is_finalized', false),
      jsonb_build_object('power', 'ITALY', 'guest_id', 'guest', 'guest_display_name', 'GuestIta')
    ),
    array['GERMANY']::text[],
    36
  );
  select count(*) into cnt from public.game_participants where game_id = g_full.id and power = 'GERMANY';
  if cnt <> 2 then
    raise exception 'Expected 2 GERMANY rows (former + replacement), got %', cnt;
  end if;
  select count(*) into cnt from public.game_participants where game_id = g_full.id and power = 'GERMANY' and user_id = u2 and left_at is not null and left_phase_index = 36 and surrendered = true;
  if cnt <> 1 then
    raise exception 'Expected former GERMANY player u2 preserved with left_phase_index=36 and surrendered=true';
  end if;
  select count(*) into cnt from public.game_participants where game_id = g_full.id and power = 'GERMANY' and user_id = u3 and left_at is null and joined_phase_index = 36;
  if cnt <> 1 then
    raise exception 'Expected new GERMANY player u3 active with joined_phase_index=36';
  end if;

  -- Verify CHECK constraints reject PII, invalid powers, and cross-game press links.
  begin
    insert into public.game_participants (game_id, power, user_id, guest_display_name)
    values (g_priv.id, 'AUSTRIA', u3, 'LeakName');
    raise exception 'Expected game_participants_uuid_no_guest_name to reject UUID with guest_display_name';
  exception when check_violation then null;
  end;

  begin
    insert into public.game_participants (game_id, power, guest_id, guest_display_name)
    values (g_priv.id, 'AUSTRIA', 'guest', 'bob@secret.com');
    raise exception 'Expected game_participants_guest_no_email to reject @ in guest_display_name';
  exception when check_violation then null;
  end;

  begin
    insert into public.game_participants (game_id, power, guest_id)
    values (g_priv.id, 'lowercase', 'guest');
    raise exception 'Expected game_participants_power_valid to reject lowercase power';
  exception when check_violation then null;
  end;

  insert into public.press_threads (game_id, thread_key, thread_type)
  values (g_full.id, 'public', 'public')
  returning id into t_pub;

  insert into public.press_threads (game_id, thread_key, thread_type)
  values (g_full.id, 'FRANCE_GERMANY', 'direct')
  returning id into t_dm;

  insert into public.press_threads (game_id, thread_key, thread_type)
  values (g_full.id, 'FRANCE_GERMANY_ITALY', 'group')
  returning id into t_grp;

  insert into public.press_thread_members (thread_id, power)
  values (t_dm, 'FRANCE'), (t_dm, 'GERMANY'), (t_grp, 'FRANCE'), (t_grp, 'GERMANY'), (t_grp, 'ITALY');

  insert into public.press_messages (game_id, thread_id, seq, sender_power, year, season, phase, body)
  values (g_full.id, t_pub, 1, 'FRANCE', 1901, 'Spring', 'Movement', 'Public cable');

  insert into public.press_threads (game_id, thread_key, thread_type)
  values (g_priv.id, 'public', 'public')
  returning id into t_other;

  begin
    insert into public.press_messages (game_id, thread_id, seq, sender_power, year, season, phase, body)
    values (g_full.id, t_other, 99, 'FRANCE', 1901, 'Spring', 'Movement', 'Cross-game spoof');
    raise exception 'Expected press_messages_thread_game_fkey to reject cross-game thread_id';
  exception when foreign_key_violation then null;
  end;

  -- Verify press_read_cursors monotonic trigger, CHECK constraints, RLS, and cascade.
  insert into public.press_read_cursors (game_id, power, channel_key, last_read_seq)
  values (g_full.id, 'FRANCE', 'public', 5);

  update public.press_read_cursors
  set last_read_seq = 2
  where game_id = g_full.id and power = 'FRANCE' and channel_key = 'public';

  select last_read_seq into cnt from public.press_read_cursors
  where game_id = g_full.id and power = 'FRANCE' and channel_key = 'public';
  if cnt <> 5 then
    raise exception 'Expected monotonic trigger to keep last_read_seq=5 on regression, got %', cnt;
  end if;

  update public.press_read_cursors
  set last_read_seq = 8
  where game_id = g_full.id and power = 'FRANCE' and channel_key = 'public';

  select last_read_seq into cnt from public.press_read_cursors
  where game_id = g_full.id and power = 'FRANCE' and channel_key = 'public';
  if cnt <> 8 then
    raise exception 'Expected monotonic trigger to advance last_read_seq to 8, got %', cnt;
  end if;

  begin
    insert into public.press_read_cursors (game_id, power, channel_key, last_read_seq)
    values (g_full.id, 'france', 'public', 1);
    raise exception 'Expected press_read_cursors power CHECK to reject lowercase power';
  exception when check_violation then null;
  end;

  begin
    insert into public.press_read_cursors (game_id, power, channel_key, last_read_seq)
    values (g_full.id, 'FRANCE', '   ', 1);
    raise exception 'Expected press_read_cursors channel_key CHECK to reject blank channel_key';
  exception when check_violation then null;
  end;

  begin
    insert into public.press_read_cursors (game_id, power, channel_key, last_read_seq)
    values (g_full.id, 'FRANCE', 'public', -1);
    raise exception 'Expected press_read_cursors last_read_seq CHECK to reject negative value';
  exception when check_violation then null;
  end;

  -- Verify public.lobby_games view is gone.
  if exists (select 1 from information_schema.views where table_schema = 'public' and table_name = 'lobby_games') then
    raise exception 'Expected public.lobby_games view to be dropped';
  end if;

  -- Verify RLS & RPC lockdowns for anon and authenticated.
  perform set_config('request.jwt.claim.sub', u1::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  set local role authenticated;

  select count(*) into cnt from public.multiplayer_games;
  if cnt <> 0 then raise exception 'authenticated saw % multiplayer_games rows', cnt; end if;
  select count(*) into cnt from public.game_participants;
  if cnt <> 0 then raise exception 'authenticated saw % game_participants rows', cnt; end if;
  select count(*) into cnt from public.game_phases;
  if cnt <> 0 then raise exception 'authenticated saw % game_phases rows', cnt; end if;
  select count(*) into cnt from public.press_threads;
  if cnt <> 0 then raise exception 'authenticated saw % press_threads rows', cnt; end if;
  select count(*) into cnt from public.press_thread_members;
  if cnt <> 0 then raise exception 'authenticated saw % press_thread_members rows', cnt; end if;
  select count(*) into cnt from public.press_messages;
  if cnt <> 0 then raise exception 'authenticated saw % press_messages rows', cnt; end if;
  select count(*) into cnt from public.press_read_cursors;
  if cnt <> 0 then raise exception 'authenticated saw % press_read_cursors rows', cnt; end if;

  if has_function_privilege('authenticated', 'public.enforce_press_read_cursor_monotonic()', 'EXECUTE') then
    raise exception 'Expected authenticated to be denied execute on enforce_press_read_cursor_monotonic';
  end if;

  begin
    perform public.handle_new_user();
    raise exception 'Expected authenticated to be denied execute on handle_new_user';
  exception when insufficient_privilege then null;
  end;

  begin
    perform public.sync_game_participants(g_full.id, '[]'::jsonb);
    raise exception 'Expected authenticated to be denied execute on sync_game_participants';
  exception when insufficient_privilege then null;
  end;

  reset role;

  -- Verify ON DELETE CASCADE removes all child rows.
  delete from public.multiplayer_games where id = g_full.id;
  if exists (select 1 from public.game_participants where game_id = g_full.id)
     or exists (select 1 from public.game_phases where game_id = g_full.id)
     or exists (select 1 from public.press_threads where game_id = g_full.id)
     or exists (select 1 from public.press_messages where game_id = g_full.id)
     or exists (select 1 from public.press_read_cursors where game_id = g_full.id) then
    raise exception 'Expected ON DELETE CASCADE to clean all child tables';
  end if;

  delete from public.multiplayer_games
  where room_code in ('mig_norm_priv', 'mig_norm_draft', 'mig_norm_sandbox');

  -- Verify zero unindexed foreign keys across public.*.
  select count(*) into unindexed_fk_count
  from pg_constraint c
  join pg_class rel on rel.oid = c.conrelid
  join pg_namespace nsp on nsp.oid = rel.relnamespace
  where nsp.nspname = 'public'
    and c.contype = 'f'
    and not exists (
      select 1
      from pg_index i
      where i.indrelid = c.conrelid
        and i.indisvalid
        and (
          select array_agg(k order by pos)
          from unnest(i.indkey) with ordinality as u(k, pos)
          where pos <= array_length(c.conkey, 1)
        ) = c.conkey::smallint[]
    );
  if unindexed_fk_count <> 0 then
    raise exception 'Found % unindexed foreign key constraints in public schema', unindexed_fk_count;
  end if;
end
$$;

-- 9. Verify next_timer_at backfill, index, and idempotent re-run for offline deadline ticks (#433).
do $$
begin
  delete from public.multiplayer_games where room_code in (
    'mig_timer_running', 'mig_timer_voting', 'mig_timer_paused', 'mig_timer_sandbox', 'mig_timer_completed'
  );

  insert into public.multiplayer_games (room_code, name, game_type, status, deadline, game_state)
  values
  (
    'mig_timer_running',
    'Running Timer',
    'PUBLIC',
    'active',
    to_timestamp(1795651200.0),
    jsonb_build_object(
      'game_id', 'mig_timer_running',
      'timer', jsonb_build_object('stage', 'running', 'deadline', 1795651200.0)
    )
  ),
  (
    'mig_timer_voting',
    'Voting Timer',
    'PRIVATE',
    'active',
    null,
    jsonb_build_object(
      'game_id', 'mig_timer_voting',
      'timer', jsonb_build_object('stage', 'voting', 'deadline', 1795651300.0)
    )
  ),
  (
    'mig_timer_paused',
    'Paused Timer',
    'PUBLIC',
    'active',
    null,
    jsonb_build_object(
      'game_id', 'mig_timer_paused',
      'timer', jsonb_build_object('stage', 'paused', 'deadline', 1795651400.0)
    )
  ),
  (
    'mig_timer_sandbox',
    'Sandbox Timer',
    'SANDBOX',
    'active',
    null,
    jsonb_build_object(
      'game_id', 'mig_timer_sandbox',
      'timer', jsonb_build_object('stage', 'running', 'deadline', 1795651500.0)
    )
  ),
  (
    'mig_timer_completed',
    'Completed Timer',
    'PUBLIC',
    'completed',
    null,
    jsonb_build_object(
      'game_id', 'mig_timer_completed',
      'timer', jsonb_build_object('stage', 'running', 'deadline', 1795651600.0)
    )
  );
end
$$;

\i supabase/migrations/20261129000001_offline_deadline_tick.sql
\i supabase/migrations/20261129000001_offline_deadline_tick.sql

do $$
declare
  ts_run timestamptz;
  ts_vote timestamptz;
  ts_pause timestamptz;
  ts_sbx timestamptz;
  ts_done timestamptz;
  idx_count integer;
begin
  select next_timer_at into ts_run from public.multiplayer_games where room_code = 'mig_timer_running';
  select next_timer_at into ts_vote from public.multiplayer_games where room_code = 'mig_timer_voting';
  select next_timer_at into ts_pause from public.multiplayer_games where room_code = 'mig_timer_paused';
  select next_timer_at into ts_sbx from public.multiplayer_games where room_code = 'mig_timer_sandbox';
  select next_timer_at into ts_done from public.multiplayer_games where room_code = 'mig_timer_completed';

  if ts_run is distinct from to_timestamp(1795651200.0) then
    raise exception 'Expected mig_timer_running.next_timer_at=1795651200, got %', ts_run;
  end if;
  if ts_vote is distinct from to_timestamp(1795651300.0) then
    raise exception 'Expected mig_timer_voting.next_timer_at=1795651300, got %', ts_vote;
  end if;
  if ts_pause is not null or ts_sbx is not null or ts_done is not null then
    raise exception 'Expected paused/sandbox/completed next_timer_at to stay NULL, got %, %, %', ts_pause, ts_sbx, ts_done;
  end if;

  select count(*) into idx_count
  from pg_indexes
  where schemaname = 'public'
    and tablename = 'multiplayer_games'
    and indexname = 'idx_multiplayer_games_active_timer';
  if idx_count <> 1 then
    raise exception 'Expected idx_multiplayer_games_active_timer index to exist';
  end if;

  delete from public.multiplayer_games where room_code in (
    'mig_timer_running', 'mig_timer_voting', 'mig_timer_paused', 'mig_timer_sandbox', 'mig_timer_completed'
  );
end
$$;

-- 10. Verify map_id on multiplayer_games and public.map_packs schema, indexes, and RLS (#481).
\i supabase/migrations/20261202010000_map_packs_and_game_map_id.sql
\i supabase/migrations/20261202010000_map_packs_and_game_map_id.sql

do $$
declare
  inserted_map_id text;
  default_map_id text;
begin
  delete from public.multiplayer_games where room_code = 'mig_map_default';
  delete from public.map_packs where id = 'mig_custom_map';

  -- Default map_id on multiplayer_games should be 'europe_1901'.
  insert into public.multiplayer_games (room_code, name, game_type, status, game_state)
  values ('mig_map_default', 'Default Map Match', 'PUBLIC', 'active', '{}'::jsonb)
  returning map_id into default_map_id;
  if default_map_id <> 'europe_1901' then
    raise exception 'Expected default map_id to be europe_1901, got %', default_map_id;
  end if;

  -- Reject invalid map_id formats via CHECK constraint.
  begin
    insert into public.multiplayer_games (room_code, name, game_type, status, map_id, game_state)
    values ('mig_map_bad', 'Invalid Map', 'PUBLIC', 'active', 'INVALID MAP!', '{}'::jsonb);
    raise exception 'Expected invalid map_id to fail CHECK constraint';
  exception when check_violation then null;
  end;

  -- Insert a valid map_packs row as privileged role.
  insert into public.map_packs (
    id, schema_version, version, name, view_box, victory_centers,
    start_season, start_year, power_count, sc_count, nodes, geometry, style
  )
  values (
    'mig_custom_map', 1, '1.0.0', 'Migration Test Map',
    '{"x":0,"y":0,"width":100,"height":100}'::jsonb, 5,
    'Spring', 431, 3, 9,
    '{"powers":{},"provinces":{}}'::jsonb,
    '{"provinces":{},"edges":[]}'::jsonb,
    '{"powers":{},"theme":{}}'::jsonb
  )
  returning id into inserted_map_id;
  if inserted_map_id <> 'mig_custom_map' then
    raise exception 'Expected mig_custom_map insert to succeed';
  end if;

  if not exists (
    select 1 from pg_indexes
    where schemaname = 'public' and tablename = 'multiplayer_games' and indexname = 'idx_multiplayer_games_map_id'
  ) then
    raise exception 'Expected idx_multiplayer_games_map_id index to exist';
  end if;

  if not exists (
    select 1 from pg_indexes
    where schemaname = 'public' and tablename = 'map_packs' and indexname = 'idx_map_packs_author_id'
  ) then
    raise exception 'Expected idx_map_packs_author_id index to exist';
  end if;

  if not exists (
    select 1 from pg_tables
    where schemaname = 'public' and tablename = 'map_packs' and rowsecurity
  ) then
    raise exception 'Expected RLS to be enabled on public.map_packs';
  end if;

  -- Under authenticated role, revoked grants and RLS must block reading/writing public.map_packs.
  set local role authenticated;
  begin
    perform count(*) from public.map_packs;
    raise exception 'Expected authenticated select on map_packs to be denied';
  exception when insufficient_privilege then null;
  end;

  begin
    insert into public.map_packs (id, name, view_box, nodes, geometry, style)
    values ('mig_denied_map', 'Denied', '{}'::jsonb, '{}'::jsonb, '{}'::jsonb, '{}'::jsonb);
    raise exception 'Expected authenticated insert into map_packs to be denied';
  exception when insufficient_privilege then null;
  end;

  reset role;

  delete from public.multiplayer_games where room_code = 'mig_map_default';
  delete from public.map_packs where id = 'mig_custom_map';
end
$$;

-- 11. Verify pg_trgm extension and search/profile indexes after double replay.
\i supabase/migrations/20261202000000_search_trgm_and_profile_indexes.sql
\i supabase/migrations/20261202000000_search_trgm_and_profile_indexes.sql

do $$
declare
  ext_count integer;
  idx_count integer;
begin
  select count(*) into ext_count
  from pg_extension
  where extname = 'pg_trgm';
  if ext_count <> 1 then
    raise exception 'Expected pg_trgm extension to be installed';
  end if;

  select count(*) into idx_count
  from pg_indexes
  where schemaname = 'public'
    and indexname in (
      'idx_multiplayer_games_name_trgm',
      'idx_profiles_display_name_trgm',
      'idx_profiles_display_name_lower',
      'idx_game_participants_user_game'
    );
  if idx_count <> 4 then
    raise exception 'Expected all 4 search/profile indexes to exist, found %', idx_count;
  end if;
end
$$;

-- 12. Verify game_results / game_power_results and record_game_result after double replay (#492).
\i supabase/migrations/20261206000000_game_results.sql
\i supabase/migrations/20261206000000_game_results.sql

do $$
declare
  v_game uuid;
  v_first bigint;
  v_second bigint;
  parent_count integer;
  child_count integer;
  kept_game uuid;
  powers jsonb;
  result jsonb;
  seen integer;
  unindexed integer;
begin
  delete from public.game_results where room_code = 'mig_results_game';
  delete from public.multiplayer_games where room_code = 'mig_results_game';

  insert into public.multiplayer_games (room_code, name, game_type, status, game_state)
  values ('mig_results_game', 'Results Match', 'PUBLIC', 'completed', '{}'::jsonb)
  returning id into v_game;

  select jsonb_agg(jsonb_build_object(
    'power', p,
    'outcome', case when p = 'FRANCE' then 'solo' else 'survived' end,
    'seated', p in ('FRANCE', 'GERMANY'),
    'final_scs', case when p = 'FRANCE' then 18 else 2 end,
    'peak_scs', case when p = 'FRANCE' then 18 else 4 end,
    'opening_orders', case when p = 'FRANCE' then 'A MAR - SPA;A PAR - BUR;F BRE - MAO' else '' end,
    'move_counts', jsonb_build_object('S|A PAR - BUR', 1),
    'support_to', '{}'::jsonb,
    'attacks_on', jsonb_build_object('GERMANY', 2)
  ))
  into powers
  from unnest(array['AUSTRIA', 'ENGLAND', 'FRANCE', 'GERMANY', 'ITALY', 'RUSSIA', 'TURKEY']) as p;

  result := jsonb_build_object(
    'room_code', 'mig_results_game',
    'map_id', 'europe_1901',
    'is_private', false,
    'outcome', 'solo',
    'winner', 'FRANCE',
    'seat_count', 2,
    'phase_count', 30,
    'movement_turns', 14,
    'start_year', 1901,
    'end_year', 1907,
    'end_season', 'Fall',
    'completed_at', '2026-12-05T12:00:00+00:00',
    'record_version', 1,
    'province_stats', jsonb_build_object('BUR', jsonb_build_array(3, 1, 0)),
    'ledger', jsonb_build_object('game_id', 'mig_results_game', 'powers', jsonb_build_object(
      'FRANCE', jsonb_build_object('power', 'FRANCE', 'player_name', null)))
  );

  -- Recording twice replaces the record: one parent, seven children.
  v_first := public.record_game_result(v_game, result, powers);
  v_second := public.record_game_result(v_game, result, powers);
  if v_first is null or v_second is null or v_first = v_second then
    raise exception 'Expected record_game_result to replace the record, got ids % and %', v_first, v_second;
  end if;

  select count(*) into parent_count from public.game_results where game_id = v_game;
  select count(*) into child_count from public.game_power_results where result_id = v_second;
  if parent_count <> 1 or child_count <> 7 then
    raise exception 'Expected 1 game_results row and 7 game_power_results rows, got % and %', parent_count, child_count;
  end if;
  if exists (select 1 from public.game_power_results where result_id = v_first) then
    raise exception 'Expected the first record''s power rows to be gone';
  end if;

  -- A ledger naming a player is refused.
  begin
    perform public.record_game_result(
      v_game,
      jsonb_set(result, '{ledger,powers,FRANCE,player_name}', '"Real Person"'::jsonb),
      powers
    );
    raise exception 'Expected a ledger with a player name to fail its CHECK constraint';
  exception when check_violation then null;
  end;

  -- The authenticated role sees no rows and cannot record.
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  set local role authenticated;
  select count(*) into seen from public.game_results;
  if seen <> 0 then
    raise exception 'Expected RLS to hide game_results from authenticated, saw % rows', seen;
  end if;
  select count(*) into seen from public.game_power_results;
  if seen <> 0 then
    raise exception 'Expected RLS to hide game_power_results from authenticated, saw % rows', seen;
  end if;
  begin
    perform public.record_game_result(v_game, result, powers);
    raise exception 'Expected authenticated to be denied record_game_result';
  exception when insufficient_privilege then null;
  end;
  reset role;

  -- Deleting the game keeps its record, anonymised: game_id becomes NULL, power rows stay.
  delete from public.multiplayer_games where id = v_game;
  select game_id into kept_game from public.game_results where id = v_second;
  if not found then
    raise exception 'Expected the game_results row to outlive its game';
  end if;
  if kept_game is not null then
    raise exception 'Expected game_id to be set NULL when the game is deleted, got %', kept_game;
  end if;
  select count(*) into child_count from public.game_power_results where result_id = v_second;
  if child_count <> 7 then
    raise exception 'Expected 7 game_power_results rows after deleting the game, got %', child_count;
  end if;

  -- Every foreign key on the two tables is covered by an index that leads with its column.
  select count(*) into unindexed
  from pg_constraint c
  where c.contype = 'f'
    and c.conrelid in ('public.game_results'::regclass, 'public.game_power_results'::regclass)
    and not exists (
      select 1 from pg_index i
      where i.indrelid = c.conrelid and i.indkey[0] = c.conkey[1]
    );
  if unindexed <> 0 then
    raise exception 'Expected every game_results / game_power_results foreign key to be indexed, % are not', unindexed;
  end if;

  if not exists (
    select 1 from pg_indexes
    where schemaname = 'public' and tablename = 'game_results' and indexname = 'idx_game_results_map_completed'
  ) then
    raise exception 'Expected idx_game_results_map_completed index to exist';
  end if;

  delete from public.game_results where id = v_second;
end
$$;

-- 13. Verify global_game_stats sums stored records per map after double replay (#536).
\i supabase/migrations/20261208000000_global_game_stats.sql
\i supabase/migrations/20261208000000_global_game_stats.sql

do $$
declare
  v_game uuid;
  i integer;
  powers jsonb;
  result jsonb;
  sums jsonb;
  prow jsonb;
begin
  delete from public.game_results where map_id = 'mig_stats_map';
  delete from public.multiplayer_games where room_code like 'mig_stats_game_%';

  -- Two records on one map: France wins the first, England the second.
  for i in 1..2 loop
    insert into public.multiplayer_games (room_code, name, game_type, status, game_state)
    values ('mig_stats_game_' || i, 'Stats Match', 'PUBLIC', 'completed', '{}'::jsonb)
    returning id into v_game;

    select jsonb_agg(jsonb_build_object(
      'power', p,
      'outcome', case
        when (i = 1 and p = 'FRANCE') or (i = 2 and p = 'ENGLAND') then 'solo'
        when p = 'AUSTRIA' then 'eliminated'
        else 'survived' end,
      'seated', true,
      'final_scs', case when (i = 1 and p = 'FRANCE') or (i = 2 and p = 'ENGLAND') then 18 else 2 end,
      'peak_scs', 5,
      'scs_captured', 3,
      'orders_total', 10,
      'eliminated_year', case when p = 'AUSTRIA' then 1904 + i end,
      'opening_orders', case when p = 'ENGLAND' then 'A LVP - YOR;F EDI - NWG;F LON - NTH' else '' end,
      'move_counts', case when p = 'FRANCE' then jsonb_build_object('S|A PAR - BUR', i) else '{}'::jsonb end,
      'support_to', case when p = 'FRANCE' then jsonb_build_object('ENGLAND', 2) else '{}'::jsonb end,
      'attacks_on', case when p = 'FRANCE' then jsonb_build_object('GERMANY', 1) else '{}'::jsonb end
    ))
    into powers
    from unnest(array['AUSTRIA', 'ENGLAND', 'FRANCE', 'GERMANY', 'ITALY', 'RUSSIA', 'TURKEY']) as p;

    result := jsonb_build_object(
      'room_code', 'mig_stats_game_' || i,
      'map_id', 'mig_stats_map',
      'outcome', 'solo',
      'winner', case when i = 1 then 'FRANCE' else 'ENGLAND' end,
      'seat_count', 7,
      'phase_count', 20,
      'movement_turns', 12,
      'start_year', 1901,
      'end_year', 1906 + i,
      'end_season', 'Fall',
      'completed_at', '2026-12-05T12:00:00+00:00',
      'record_version', 1,
      'province_stats', jsonb_build_object('BUR', jsonb_build_array(2, 1, i)),
      'ledger', jsonb_build_object('game_id', 'mig_stats_game_' || i, 'powers', '{}'::jsonb)
    );
    perform public.record_game_result(v_game, result, powers);
  end loop;

  sums := public.global_game_stats('mig_stats_map');

  if sums -> 'totals' <> jsonb_build_object(
    'games', 2, 'phases', 40, 'movement_turns', 24, 'years', 13, 'orders', 140
  ) then
    raise exception 'Unexpected global_game_stats totals: %', sums -> 'totals';
  end if;

  select x into prow from jsonb_array_elements(sums -> 'powers') x where x ->> 'power' = 'FRANCE';
  if (prow ->> 'games')::int <> 2 or (prow ->> 'solos')::int <> 1 or (prow ->> 'survived')::int <> 1
     or (prow ->> 'final_scs')::int <> 20 or (prow ->> 'years')::int <> 13 then
    raise exception 'Unexpected FRANCE sums: %', prow;
  end if;
  select x into prow from jsonb_array_elements(sums -> 'powers') x where x ->> 'power' = 'AUSTRIA';
  if (prow ->> 'eliminated')::int <> 2 or (prow ->> 'eliminated_years')::int <> 3811
     or (prow ->> 'eliminated_count')::int <> 2 then
    raise exception 'Unexpected AUSTRIA sums: %', prow;
  end if;

  if sums -> 'openings' <> jsonb_build_array(jsonb_build_object(
    'power', 'ENGLAND', 'orders', 'A LVP - YOR;F EDI - NWG;F LON - NTH',
    'games', 2, 'solos', 1, 'final_scs', 20
  )) then
    raise exception 'Unexpected global_game_stats openings: %', sums -> 'openings';
  end if;
  if sums -> 'moves' <> jsonb_build_array(jsonb_build_object(
    'power', 'FRANCE', 'move', 'S|A PAR - BUR', 'count', 3, 'games', 2
  )) then
    raise exception 'Unexpected global_game_stats moves: %', sums -> 'moves';
  end if;
  if sums -> 'provinces' <> jsonb_build_array(jsonb_build_object(
    'province', 'BUR', 'bounces', 4, 'captures', 2, 'dislodgements', 3, 'games', 2
  )) then
    raise exception 'Unexpected global_game_stats provinces: %', sums -> 'provinces';
  end if;
  if sums -> 'supports' <> jsonb_build_array(jsonb_build_object(
    'from_power', 'FRANCE', 'to_power', 'ENGLAND', 'count', 4, 'games', 2
  )) or sums -> 'attacks' <> jsonb_build_array(jsonb_build_object(
    'from_power', 'FRANCE', 'to_power', 'GERMANY', 'count', 2, 'games', 2
  )) then
    raise exception 'Unexpected global_game_stats pairs: % / %', sums -> 'supports', sums -> 'attacks';
  end if;

  -- Another map's records are not counted, and a map with none sums to zero.
  if (public.global_game_stats('mig_no_such_map') -> 'totals' ->> 'games')::int <> 0
     or public.global_game_stats('mig_no_such_map') -> 'powers' <> '[]'::jsonb then
    raise exception 'Expected an empty map to sum to zero';
  end if;

  -- Only the service role may call it.
  if has_function_privilege('authenticated', 'public.global_game_stats(text)', 'EXECUTE')
     or has_function_privilege('anon', 'public.global_game_stats(text)', 'EXECUTE') then
    raise exception 'Expected authenticated and anon to be denied global_game_stats';
  end if;
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  set local role authenticated;
  begin
    perform public.global_game_stats('mig_stats_map');
    raise exception 'Expected authenticated to be denied global_game_stats';
  exception when insufficient_privilege then null;
  end;
  reset role;

  delete from public.game_results where map_id = 'mig_stats_map';
  delete from public.multiplayer_games where room_code like 'mig_stats_game_%';
end
$$;

-- 11. A map pack's looks (`skins`, `default_skin`) on public.map_packs; old rows read as none.
\i supabase/migrations/20261209000000_map_packs_skins.sql
\i supabase/migrations/20261209000000_map_packs_skins.sql

do $$
declare
  stored_skins jsonb;
  stored_default text;
begin
  delete from public.map_packs where id = 'mig_looks_map';

  insert into public.map_packs (id, name, view_box, nodes, geometry, style)
  values ('mig_looks_map', 'Looks Test Map', '{"x":0,"y":0,"width":100,"height":100}'::jsonb,
          '{}'::jsonb, '{}'::jsonb, '{}'::jsonb)
  returning skins, default_skin into stored_skins, stored_default;
  if stored_skins <> '[]'::jsonb or stored_default is not null then
    raise exception 'Expected a row without looks to hold skins [] and no default_skin';
  end if;

  update public.map_packs
  set skins = '[{"id":"lamplit","name":"Lamplit","themes":["1901"]}]'::jsonb,
      default_skin = 'classic'
  where id = 'mig_looks_map'
  returning skins, default_skin into stored_skins, stored_default;
  if stored_skins -> 0 ->> 'id' <> 'lamplit' or stored_default <> 'classic' then
    raise exception 'Expected map_packs to store a map''s looks';
  end if;

  delete from public.map_packs where id = 'mig_looks_map';
end
$$;

-- 12. Deleting an account (#591): seats and hosted games survive with no account, profiles go,
-- and `forget_account` strips the id from stored admin logs.
\i supabase/migrations/20261211000000_account_deletion.sql
\i supabase/migrations/20261211000000_account_deletion.sql

do $$
declare
  gone uuid := 'aaaaaaaa-0591-4000-8000-000000000001';
  kept uuid := 'aaaaaaaa-0591-4000-8000-000000000002';
  gid uuid;
  seat record;
  log jsonb;
begin
  delete from public.multiplayer_games where room_code = 'mig_delete_acct';
  delete from auth.users where id in (gone, kept);
  insert into auth.users (id, email) values (gone, 'gone@example.com'), (kept, 'kept@example.com');

  insert into public.multiplayer_games (
    room_code, name, game_type, status, host_user_id, phase, season, year, game_state
  )
  values (
    'mig_delete_acct', 'Deleted Account Test', 'PUBLIC', 'completed', gone,
    'Movement', 'Spring', 1901,
    jsonb_build_object('admin_log', jsonb_build_array(
      jsonb_build_object('id', 'a', 'actor_id', gone::text, 'actor', '',
                         'acknowledged_by', jsonb_build_array(gone::text, kept::text, 'FRANCE')),
      jsonb_build_object('id', 'b', 'actor_id', kept::text,
                         'acknowledged_by', jsonb_build_array(gone::text))
    ))
  )
  returning id into gid;
  insert into public.game_participants (game_id, power, user_id)
  values (gid, 'FRANCE', gone), (gid, 'ENGLAND', kept);

  perform public.forget_account(gone);
  select game_state -> 'admin_log' into log from public.multiplayer_games where id = gid;
  if log -> 0 -> 'actor_id' <> 'null'::jsonb
     or log -> 0 -> 'acknowledged_by' <> jsonb_build_array(kept::text, 'FRANCE')
     or log -> 1 ->> 'actor_id' <> kept::text
     or log -> 1 -> 'acknowledged_by' <> '[]'::jsonb then
    raise exception 'forget_account left the deleted account in the admin log: %', log;
  end if;

  delete from auth.users where id = gone;

  if exists (select 1 from public.profiles where id = gone) then
    raise exception 'Expected the deleted account''s profile to cascade away';
  end if;
  if (select host_user_id from public.multiplayer_games where id = gid) is not null then
    raise exception 'Expected host_user_id to be set null when the host account is deleted';
  end if;
  select * into seat from public.game_participants where game_id = gid and power = 'FRANCE';
  if seat is null or seat.user_id is not null or seat.guest_id is not null or seat.left_at is not null then
    raise exception 'Expected the deleted account''s seat to stay with no user_id or guest_id';
  end if;
  if (select user_id from public.game_participants where game_id = gid and power = 'ENGLAND') <> kept then
    raise exception 'Deleting one account changed another player''s seat';
  end if;

  -- The backend resends the seat with both ids null, which must leave it in place.
  perform public.sync_game_participants(
    gid,
    jsonb_build_array(
      jsonb_build_object('power', 'FRANCE', 'user_id', null, 'guest_id', null),
      jsonb_build_object('power', 'ENGLAND', 'user_id', kept, 'guest_id', null)
    )
  );
  if (select count(*) from public.game_participants where game_id = gid) <> 2 then
    raise exception 'Resending a deleted account''s seat replaced its row';
  end if;

  delete from public.multiplayer_games where id = gid;
  delete from auth.users where id = kept;
end
$$;

-- Stale draft sandboxes are reaped (#437): only unsaved DRAFT rows past their window, with their
-- phases; saved sandboxes, matches and fresh drafts stay.
do $$
declare
  owner uuid := '43743743-7437-4374-3743-743743743743';
  old_guest uuid;
  reaped integer;
begin
  if has_function_privilege('anon', 'public.reap_stale_drafts(integer, integer, integer)', 'execute')
     or has_function_privilege('authenticated', 'public.reap_stale_drafts(integer, integer, integer)', 'execute') then
    raise exception 'Clients must not be able to run the draft reaper';
  end if;

  insert into auth.users (id, email) values (owner, 'drafts@example.com');

  insert into public.multiplayer_games (room_code, name, status, game_type, creator_guest_id, updated_at)
  values
    ('solo_reap_guest_old', 'Old guest draft', 'active', 'DRAFT', 'guest', now() - interval '40 days'),
    ('solo_reap_guest_new', 'Fresh guest draft', 'active', 'DRAFT', 'guest', now() - interval '10 days');
  insert into public.multiplayer_games (room_code, name, status, game_type, host_user_id, updated_at)
  values
    ('solo_reap_user_mid', 'User draft, 40 days', 'active', 'DRAFT', owner, now() - interval '40 days'),
    ('solo_reap_user_old', 'User draft, 100 days', 'active', 'DRAFT', owner, now() - interval '100 days'),
    ('saved_reap_old', 'Saved sandbox', 'active', 'SANDBOX', owner, now() - interval '400 days'),
    ('mp_reap_old', 'Old match', 'completed', 'PUBLIC', owner, now() - interval '400 days');

  select id into old_guest from public.multiplayer_games where room_code = 'solo_reap_guest_old';
  insert into public.game_phases (game_id, phase_index, year, season, phase, snapshot)
  values (old_guest, 0, 1901, 'Spring', 'Movement', '{}'::jsonb);

  -- A batch of 1 still takes everything due, a row at a time.
  reaped := public.reap_stale_drafts(30, 90, 1);
  if reaped <> 2 then
    raise exception 'Expected 2 stale drafts reaped, got %', reaped;
  end if;
  if exists (
    select 1 from public.multiplayer_games
    where room_code in ('solo_reap_guest_old', 'solo_reap_user_old')
  ) then
    raise exception 'A stale draft survived the reaper';
  end if;
  if (
    select count(*) from public.multiplayer_games
    where room_code in ('solo_reap_guest_new', 'solo_reap_user_mid', 'saved_reap_old', 'mp_reap_old')
  ) <> 4 then
    raise exception 'The reaper deleted a fresh draft, a saved sandbox or a match';
  end if;
  if exists (select 1 from public.game_phases where game_id = old_guest) then
    raise exception 'A reaped draft left its phases behind';
  end if;
  if public.reap_stale_drafts() <> 0 then
    raise exception 'A second run found more to reap';
  end if;

  delete from public.multiplayer_games where room_code like '%\_reap\_%';
  delete from auth.users where id = owner;
end
$$;

-- Issue #494: turn email settings are the backend's alone, and deleting the account removes them.
-- Issue #928: the retired sent-email ledger is gone.
do $$
declare
  member uuid := '49449449-4944-4944-4944-494494494494';
  cnt integer;
  token uuid;
begin
  insert into auth.users (id, email, raw_user_meta_data)
  values (member, 'turns@example.com', '{"display_name": "Turns"}'::jsonb);

  insert into public.notification_settings (user_id) values (member);
  select unsubscribe_token into token from public.notification_settings where user_id = member;
  if token is null then
    raise exception 'notification_settings gave no unsubscribe token';
  end if;
  if not (select email_on_adjudication from public.notification_settings where user_id = member) then
    raise exception 'Turn emails should default to on';
  end if;

  if to_regclass('public.notification_log') is not null then
    raise exception 'notification_log should have been dropped (#928)';
  end if;

  perform set_config('request.jwt.claim.sub', member::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  set local role authenticated;
  -- The grants at the top of this file mirror Supabase's defaults, so this proves RLS blocks it.
  select count(*) into cnt from public.notification_settings;
  if cnt <> 0 then raise exception 'authenticated saw % notification_settings rows', cnt; end if;
  reset role;

  delete from auth.users where id = member;
  if exists (select 1 from public.notification_settings where user_id = member) then
    raise exception 'Deleting an account left its notification_settings row';
  end if;
end
$$;

-- Issue #683: the notification bell. Notices are the backend's alone, one per (account, match,
-- kind, turn), deleted with the account or match, and pruned after 30 days.
do $$
declare
  member uuid := '68368368-6836-6836-6836-683683683683';
  player uuid := '68368368-6836-6836-6836-683683683684';
  cnt integer;
begin
  insert into auth.users (id, email, raw_user_meta_data)
  values (member, 'bell@example.com', '{"display_name": "Bell"}'::jsonb);
  insert into public.multiplayer_games (room_code, name, status, game_type, host_user_id)
  values ('mp_bell', 'Bell match', 'active', 'PUBLIC', member);

  insert into public.notifications (user_id, game_code, kind, turn_label, payload)
  values (member, 'mp_bell', 'orders_due', 'Fall 1901 Movement', '{"power_name": "France"}')
  on conflict (user_id, game_code, kind, turn_label) do nothing;
  insert into public.notifications (user_id, game_code, kind, turn_label, payload)
  values (member, 'mp_bell', 'orders_due', 'Fall 1901 Movement', '{"power_name": "France"}')
  on conflict (user_id, game_code, kind, turn_label) do nothing;
  select count(*) into cnt from public.notifications where user_id = member;
  if cnt <> 1 then
    raise exception 'One turn made % notices for one account', cnt;
  end if;

  begin
    insert into public.notifications (user_id, game_code, kind, turn_label)
    values (member, 'mp_bell', 'press', 'Fall 1901 Movement');
    raise exception 'An unknown notice kind was accepted';
  exception when check_violation then null;
  end;

  perform set_config('request.jwt.claim.sub', member::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  set local role authenticated;
  -- The grants at the top of this file mirror Supabase's defaults, so this proves RLS blocks it.
  select count(*) into cnt from public.notifications;
  if cnt <> 0 then raise exception 'authenticated saw % notifications rows', cnt; end if;
  reset role;

  -- The prune deletes only notices past the window.
  insert into public.notifications (user_id, game_code, kind, turn_label, created_at)
  values (member, 'mp_bell', 'game_over', 'Fall 1907 Movement', now() - interval '31 days');
  if public.prune_notifications() <> 1 then
    raise exception 'The prune did not delete exactly the stale notice';
  end if;
  select count(*) into cnt from public.notifications where user_id = member;
  if cnt <> 1 then raise exception 'The prune left % notices, expected 1', cnt; end if;

  delete from public.multiplayer_games where room_code = 'mp_bell';
  if exists (select 1 from public.notifications where game_code = 'mp_bell') then
    raise exception 'Deleting a match left its notices';
  end if;
  -- A player who is not the host deletes their account while the match goes on.
  insert into auth.users (id, email, raw_user_meta_data)
  values (player, 'bell.player@example.com', '{"display_name": "Bell Player"}'::jsonb);
  insert into public.multiplayer_games (room_code, name, status, game_type, host_user_id)
  values ('mp_bell', 'Bell match', 'active', 'PUBLIC', member);
  insert into public.notifications (user_id, game_code, kind, turn_label)
  values (player, 'mp_bell', 'orders_due', 'Spring 1902 Movement');
  delete from auth.users where id = player;
  if exists (select 1 from public.notifications where user_id = player) then
    raise exception 'Deleting an account left its notices';
  end if;
  delete from public.multiplayer_games where room_code = 'mp_bell';
  delete from auth.users where id = member;
end
$$;

-- Issue #852: Deleting a registered account that has a `public.game_bans` row (surrender or host
-- ban) must succeed. `user_id`, `banned_by`, and `lifted_by` are set null; the row survives with
-- both `user_id` and `guest_id` null (matching `game_participants`).
\i supabase/migrations/20261220000000_game_bans_allow_deleted_user.sql
\i supabase/migrations/20261220000000_game_bans_allow_deleted_user.sql

do $$
declare
  banned_user uuid := '85285285-8528-4852-8528-000000000001';
  host_user uuid := '85285285-8528-4852-8528-000000000002';
  gid uuid;
  ban_row public.game_bans%rowtype;
begin
  delete from public.multiplayer_games where room_code = 'mig_ban_delete';
  delete from auth.users where id in (banned_user, host_user);

  insert into auth.users (id, email)
  values
    (banned_user, 'banned.852@example.com'),
    (host_user, 'host.852@example.com');

  insert into public.multiplayer_games (room_code, name, status, game_type, host_user_id)
  values ('mig_ban_delete', 'Ban Delete Test', 'active', 'PUBLIC', host_user)
  returning id into gid;

  insert into public.game_bans (game_id, user_id, guest_id, reason, banned_by, lifted_by, lifted_at)
  values (gid, banned_user, null, 'surrender', banned_user, host_user, now());

  delete from auth.users where id = banned_user;

  select * into ban_row from public.game_bans where game_id = gid;
  if not found then
    raise exception 'Expected game_bans row to survive deleting the banned user';
  end if;
  if ban_row.user_id is not null or ban_row.guest_id is not null then
    raise exception 'Expected deleted user ban to have null user_id and guest_id, got % / %',
      ban_row.user_id, ban_row.guest_id;
  end if;
  if ban_row.banned_by is not null then
    raise exception 'Expected banned_by to be set null when banned user is deleted, got %',
      ban_row.banned_by;
  end if;
  if ban_row.lifted_by is distinct from host_user then
    raise exception 'Expected lifted_by to remain host_user, got %', ban_row.lifted_by;
  end if;

  delete from public.multiplayer_games where id = gid;
  delete from auth.users where id = host_user;
end
$$;

-- Display names are unique, ignoring case and spacing, and the old shared 'Envoy' is replaced.
drop index public.idx_profiles_display_name_unique;

do $$
declare
  ids uuid[] := array[
    '10231023-1023-4023-8023-000000000001', '10231023-1023-4023-8023-000000000002',
    '10231023-1023-4023-8023-000000000003', '10231023-1023-4023-8023-000000000004',
    '10231023-1023-4023-8023-000000000005', '10231023-1023-4023-8023-000000000006',
    '10231023-1023-4023-8023-000000000007', '10231023-1023-4023-8023-000000000008'
  ]::uuid[];
  names text[] := array[
    'Cavour', 'CAVOUR', 'Cavour 2', 'cavour',
    'Abcdefghijklmnopqrstuvwx', 'abcdefghijklmnopqrstuvwx', 'Envoy', 'Envoy'
  ];
begin
  for i in 1..8 loop
    insert into auth.users (id, email) values (ids[i], 'unique' || i || '@example.com');
    update public.profiles
    set display_name = names[i], created_at = '2026-01-01'::timestamptz + make_interval(days => i)
    where id = ids[i];
  end loop;
end
$$;

\i supabase/migrations/20261223190000_unique_display_names.sql
\i supabase/migrations/20261223190000_unique_display_names.sql

do $$
declare
  got text[];
  u1 uuid := '10231023-1023-4023-8023-000000000001';
  u2 uuid := '10231023-1023-4023-8023-000000000002';
  e1 uuid := '10231023-1023-4023-8023-000000000007';
  e2 uuid := '10231023-1023-4023-8023-000000000008';
  newcomer uuid := '10231023-1023-4023-8023-000000000009';
  new_name text;
begin
  select array_agg(display_name order by id) into got
  from public.profiles where id::text like '10231023-%' and id not in (e1, e2);
  if got is distinct from array[
    'Cavour', 'CAVOUR 3', 'Cavour 2', 'cavour 4',
    'Abcdefghijklmnopqrstuvwx', 'abcdefghijklmnopqrstuv 2'
  ] then
    raise exception 'Unexpected names after the clean-up: %', got;
  end if;
  select array_agg(display_name) into got from public.profiles where id in (e1, e2);
  if got[1] = got[2] or got[1] !~ '^Envoy [0-9]{4,}$' or got[2] !~ '^Envoy [0-9]{4,}$' then
    raise exception 'Expected each old Envoy to get its own name, got %', got;
  end if;

  -- A rename cannot take a name, in any case or spacing, even with the backend's role.
  set local role service_role;
  begin
    update public.profiles set display_name = 'cAVOUR' where id = u2;
    raise exception 'A taken display name was accepted';
  exception when unique_violation then null;
  end;
  begin
    update public.profiles set display_name = 'Cavour  2' where id = u2;
    raise exception 'A taken display name with extra spaces was accepted';
  exception when unique_violation then null;
  end;
  reset role;

  -- An owner may change the case of their own name.
  update public.profiles set display_name = 'CaVour' where id = u1;

  -- Sign-up with a taken name succeeds under a generated name.
  insert into auth.users (id, email, raw_user_meta_data)
  values (newcomer, 'newcomer@example.com', '{"display_name": " cavour "}'::jsonb);
  select display_name into new_name from public.profiles where id = newcomer;
  if new_name !~ '^Envoy [0-9]{4,}$' then
    raise exception 'Expected a taken sign-up name to become a generated one, got %', new_name;
  end if;

  delete from auth.users where id::text like '10231023-%';
end
$$;
