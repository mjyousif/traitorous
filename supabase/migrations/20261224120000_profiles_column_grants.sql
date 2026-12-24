-- Browsers read public.profiles by column, matching how the backend already limits writes to the
-- table. A column added later stays with the backend until it is listed here on purpose.
-- Revoking the table grant also clears any older column grants.

revoke select on table public.profiles from public, anon, authenticated;

grant select (id, display_name, avatar_url, created_at, updated_at)
  on table public.profiles to anon, authenticated;
