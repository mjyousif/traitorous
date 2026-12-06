"""Idempotent CLI seeder uploading local Map Packs (`maps/<map_id>/`) to Supabase + Storage."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BACKEND_DIR = ROOT / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from domain.map_pack import (  # noqa: E402
    GeometryLayer,
    MapManifest,
    OpeningsLayer,
    StyleLayer,
)
from storage.map_store import _ALLOWED_ART_MIME_TYPES, LocalFileMapStore  # noqa: E402
from storage.supabase_http import is_persistence_enabled  # noqa: E402
from storage.supabase_map_store import SupabaseMapStore  # noqa: E402


def _collect_art_files(map_dir: Path) -> list[tuple[str, bytes]]:
    art_dir = map_dir / "art"
    if not art_dir.is_dir():
        return []
    out: list[tuple[str, bytes]] = []
    for path in sorted(art_dir.rglob("*")):
        if not path.is_file():
            continue
        if path.suffix.lower() not in _ALLOWED_ART_MIME_TYPES:
            continue
        rel = path.relative_to(art_dir).as_posix()
        out.append((rel, path.read_bytes()))
    return out


def seed_maps(
    *,
    maps_dir: Path,
    map_ids: list[str] | None = None,
    dry_run: bool = False,
) -> int:
    local = LocalFileMapStore(maps_dir)
    manifests = [local.get_manifest(mid) for mid in map_ids] if map_ids else local.list_manifests()
    if not manifests:
        print("No valid map packs found to seed.")
        return 0

    supa_store: SupabaseMapStore | None = None
    if not dry_run:
        if not is_persistence_enabled():
            print(
                "Error: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set (or pass --dry-run).",
                file=sys.stderr,
            )
            return 1
        supa_store = SupabaseMapStore()

    try:
        for manifest in manifests:
            nodes = local.get_nodes(manifest.id)
            geometry = GeometryLayer.model_validate_json(local.get_geometry_bytes(manifest.id))
            style = StyleLayer.model_validate_json(local.get_style_bytes(manifest.id))
            openings = OpeningsLayer.model_validate_json(local.get_openings_bytes(manifest.id))
            art_files = _collect_art_files(maps_dir / manifest.id)

            validated_manifest = MapManifest.model_validate(manifest)
            if dry_run:
                print(
                    f"[dry-run] Validated '{validated_manifest.id}' "
                    f"({len(nodes.powers)} powers, {len(nodes.provinces)} provinces, "
                    f"{len(art_files)} art assets, {len(openings.openings)} openings)"
                )
                continue

            if supa_store is None:
                raise RuntimeError("SupabaseMapStore not initialized")
            for rel_path, content in art_files:
                supa_store.upload_art_asset(validated_manifest.id, rel_path, content)
            supa_store.upsert_map_pack(
                validated_manifest,
                nodes,
                geometry,
                style,
                openings,
            )
            print(
                f"Seeded '{validated_manifest.id}' v{validated_manifest.version} "
                f"({len(art_files)} art assets)"
            )
    finally:
        if supa_store is not None:
            supa_store.close()

    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Seed Map Packs into Supabase + Storage.")
    parser.add_argument(
        "--map",
        dest="map_ids",
        action="append",
        help="Specific map ID to seed (repeatable). Defaults to all packs in maps/.",
    )
    parser.add_argument(
        "--maps-dir",
        type=Path,
        default=ROOT / "maps",
        help="Path to the maps directory (defaults to repo-root maps/).",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Validate all Map Pack files locally without writing to Supabase.",
    )
    args = parser.parse_args(argv)
    return seed_maps(maps_dir=args.maps_dir, map_ids=args.map_ids, dry_run=args.dry_run)


if __name__ == "__main__":
    raise SystemExit(main())
