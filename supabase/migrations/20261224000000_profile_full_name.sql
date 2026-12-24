-- Add optional editable full_name column to public.profiles (owner-only via /api/account/name).

alter table public.profiles
  add column if not exists full_name text;

alter table public.profiles
  drop constraint if exists profiles_full_name_length;

alter table public.profiles
  add constraint profiles_full_name_length check (
    full_name is null or (char_length(btrim(full_name)) between 1 and 80)
  );
