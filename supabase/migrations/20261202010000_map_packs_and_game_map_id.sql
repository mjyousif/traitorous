-- Phase 2 (#481): Map-agnostic matches (`multiplayer_games.map_id`) + `public.map_packs` JSONB store
-- + guarded Supabase Storage `map-assets` bucket.
-- 100% idempotent and safe for double-replay in `--single-transaction`.

-- ---------------------------------------------------------------------------
-- 1. `public.multiplayer_games.map_id`
-- ---------------------------------------------------------------------------
alter table public.multiplayer_games
  add column if not exists map_id text not null default 'europe_1901';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'multiplayer_games_map_id_check'
      and conrelid = 'public.multiplayer_games'::regclass
  ) then
    alter table public.multiplayer_games
      add constraint multiplayer_games_map_id_check
      check (map_id ~ '^[a-z0-9_-]{1,64}$');
  end if;
end $$;

create index if not exists idx_multiplayer_games_map_id
  on public.multiplayer_games (map_id);

-- ---------------------------------------------------------------------------
-- 2. `public.map_packs` (4-layer structured JSONB storage)
-- ---------------------------------------------------------------------------
create table if not exists public.map_packs (
  id text primary key check (id ~ '^[a-z0-9_-]{1,64}$'),
  schema_version integer not null default 1 check (schema_version >= 1),
  version text not null default '1.0.0' check (btrim(version) <> ''),
  name text not null check (btrim(name) <> ''),
  author_id uuid references auth.users(id) on delete set null,
  is_public boolean not null default true,
  view_box jsonb not null,
  victory_centers integer not null default 18 check (victory_centers >= 1),
  start_season text not null default 'Spring' check (start_season in ('Spring', 'Fall')),
  start_year integer not null default 1901,
  power_count integer not null default 0 check (power_count >= 0),
  sc_count integer not null default 0 check (sc_count >= 0),
  art_manifest jsonb not null default '{}'::jsonb,
  has_openings boolean not null default false,
  nodes jsonb not null,
  geometry jsonb not null,
  style jsonb not null,
  openings jsonb not null default '{"openings": []}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Required: every foreign key column on `public.*` must be indexed.
create index if not exists idx_map_packs_author_id
  on public.map_packs (author_id);

create index if not exists idx_map_packs_is_public
  on public.map_packs (is_public)
  where is_public = true;

alter table public.map_packs enable row level security;
revoke all on table public.map_packs from anon, authenticated;
grant select, insert, update, delete on table public.map_packs to service_role;

drop policy if exists "Service role manages map packs" on public.map_packs;
create policy "Service role manages map packs"
  on public.map_packs
  for all
  to service_role
  using (true)
  with check (true);

-- ---------------------------------------------------------------------------
-- 3. Guarded Supabase Storage `map-assets` bucket (skipped in vanilla CI Postgres)
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (
    select 1 from information_schema.schemata where schema_name = 'storage'
  ) and exists (
    select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'buckets'
  ) then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values (
      'map-assets',
      'map-assets',
      true,
      5242880,
      array['image/svg+xml', 'image/png', 'image/webp']
    )
    on conflict (id) do update
      set public = excluded.public,
          file_size_limit = excluded.file_size_limit,
          allowed_mime_types = excluded.allowed_mime_types;

    if exists (
      select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'objects'
    ) then
      drop policy if exists "Public read map assets" on storage.objects;
      create policy "Public read map assets"
        on storage.objects
        for select
        to anon, authenticated, service_role
        using (bucket_id = 'map-assets');

      drop policy if exists "Service role manages map assets" on storage.objects;
      create policy "Service role manages map assets"
        on storage.objects
        for all
        to service_role
        using (bucket_id = 'map-assets')
        with check (bucket_id = 'map-assets');
    end if;
  end if;
end $$;

notify pgrst, 'reload schema';
