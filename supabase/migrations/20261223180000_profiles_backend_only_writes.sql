-- Profiles are written by the backend (service_role) and the sign-up trigger only, so the API's
-- validation always applies. Browsers keep read access. Earlier migrations recreate the update
-- policy on every replay, so it is dropped again here.

drop policy if exists "Users can update their own profile" on public.profiles;

revoke insert, update, delete, truncate on table public.profiles from public, anon, authenticated;

-- An avatar is a bundled portrait or nothing.
update public.profiles
set avatar_url = null, updated_at = timezone('utc'::text, now())
where avatar_url is not null
  and avatar_url !~ '^/portraits/[a-z0-9_]{1,40}\.jpg$';

alter table public.profiles
  drop constraint if exists profiles_avatar_url_portrait;

alter table public.profiles
  add constraint profiles_avatar_url_portrait check (
    avatar_url is null or avatar_url ~ '^/portraits/[a-z0-9_]{1,40}\.jpg$'
  );
