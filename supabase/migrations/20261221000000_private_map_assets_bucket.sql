-- Make the map-assets Storage bucket private (#api-security-auth-audit).
-- All map pack art (including unpublished drafts) is served exclusively through
-- the authorized backend endpoint `GET /api/maps/{map_id}/art/{asset_path}`.
-- Safe to re-run (idempotent).

do $$
begin
  if exists (
    select 1 from information_schema.schemata where schema_name = 'storage'
  ) and exists (
    select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'buckets'
  ) then
    update storage.buckets
       set public = false
     where id = 'map-assets';

    if exists (
      select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'objects'
    ) then
      drop policy if exists "Public read map assets" on storage.objects;
    end if;
  end if;
end $$;
