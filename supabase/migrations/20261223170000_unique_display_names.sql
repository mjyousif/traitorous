-- Display names identify an account at sign-in, so no two accounts may share one.
--   1. Rename existing repeats: the oldest account keeps the name, later ones get " 2", " 3", ...
--   2. Enforce uniqueness, ignoring case and spacing. 'Envoy', the placeholder for an account that
--      has not chosen a name yet, is exempt.
--   3. Sign-up with a name that is taken falls back to 'Envoy' instead of failing.
-- The index expression collapses spaces so that the clean-up in 20261121000000, which runs again
-- on every deploy, can never turn two different names into the same one.

-- No name may change between the clean-up and the index build.
lock table public.profiles in share row exclusive mode;

do $$
declare
  repeat_row record;
  suffix text;
  candidate text;
  n integer;
begin
  for repeat_row in
    select id, clean
    from (
      select
        id,
        clean,
        created_at,
        row_number() over (partition by lower(clean) order by created_at, id) as rank
      from (
        select
          id,
          created_at,
          regexp_replace(btrim(display_name), '[[:space:]]+', ' ', 'g') as clean
        from public.profiles
      ) names
      where lower(clean) <> 'envoy'
    ) ranked
    where rank > 1
    order by created_at, id
  loop
    n := 2;
    loop
      suffix := ' ' || n;
      candidate := rtrim(left(repeat_row.clean, 24 - char_length(suffix))) || suffix;
      exit when not exists (
        select 1
        from public.profiles
        where lower(regexp_replace(btrim(display_name), '[[:space:]]+', ' ', 'g')) = lower(candidate)
      );
      n := n + 1;
    end loop;

    update public.profiles
    set display_name = candidate, updated_at = timezone('utc'::text, now())
    where id = repeat_row.id;
  end loop;
end
$$;

create unique index if not exists idx_profiles_display_name_unique
  on public.profiles (lower(regexp_replace(btrim(display_name), '[[:space:]]+', ' ', 'g')))
  where lower(regexp_replace(btrim(display_name), '[[:space:]]+', ' ', 'g')) <> 'envoy';

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  raw_name text := regexp_replace(
    btrim(coalesce(new.raw_user_meta_data->>'display_name', '')),
    '[[:space:]]+',
    ' ',
    'g'
  );
begin
  if raw_name = ''
    or position('@' in raw_name) > 0
    or char_length(raw_name) < 2
    or char_length(raw_name) > 24
  then
    raw_name := 'Envoy';
  end if;

  begin
    insert into public.profiles (id, display_name)
    values (new.id, raw_name)
    on conflict (id) do nothing;
  exception when unique_violation then
    insert into public.profiles (id, display_name)
    values (new.id, 'Envoy')
    on conflict (id) do nothing;
  end;
  return new;
end;
$$;

revoke execute on function public.handle_new_user() from public, anon, authenticated;
