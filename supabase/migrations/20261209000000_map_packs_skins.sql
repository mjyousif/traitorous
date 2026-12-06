-- Migration: 20261209000000_map_packs_skins.sql
-- A map pack's looks (`manifest.skins`, `manifest.defaultSkin`) in `public.map_packs`.
--
-- Production reads map packs from this table (`SupabaseMapStore`), which had no place for a
-- map's looks, so the deploy's seed dropped them and every theme drew the pack's own art.
-- `skins` holds the `MapSkinDef` list as the manifest writes it; `default_skin` names the look
-- drawn for a theme no look names. A row saved before this migration reads as a map with none.
--
-- Re-runnable: CI applies every migration twice and deploy re-applies them all.

alter table public.map_packs
  add column if not exists skins jsonb not null default '[]'::jsonb,
  add column if not exists default_skin text;

notify pgrst, 'reload schema';
