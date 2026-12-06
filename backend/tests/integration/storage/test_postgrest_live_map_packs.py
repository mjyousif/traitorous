"""Live PostgREST <-> PostgreSQL round trip of a map pack's looks through `public.map_packs`.

Production reads map packs from this table, so a look the row drops is never drawn. Skipped
unless `TEST_POSTGREST_URL` is set, like `test_postgrest_live.py`, whose fixture it uses.
"""

from domain.map_pack import GeometryLayer, OpeningsLayer, StyleLayer
from domain.map_skins import find_skin
from storage.map_store import LocalFileMapStore
from storage.supabase_map_store import SupabaseMapStore
from tests.integration.storage.test_postgrest_live import (  # noqa: F401 (fixture)
    live_postgrest,
    pytestmark,
)

LIVE_MAP_ID = "live_looks_europe"


def test_europes_looks_survive_a_seed_and_read_against_live_postgrest(live_postgrest):  # noqa: F811
    local = LocalFileMapStore()
    europe = local.get_manifest("europe_1901")
    assert europe.skins, "europe_1901 ships looks; this test needs them"

    writer = SupabaseMapStore()
    try:
        writer.upsert_map_pack(
            europe.model_copy(update={"id": LIVE_MAP_ID}),
            local.get_nodes(europe.id),
            GeometryLayer.model_validate_json(local.get_geometry_bytes(europe.id)),
            StyleLayer.model_validate_json(local.get_style_bytes(europe.id)),
            OpeningsLayer.model_validate_json(local.get_openings_bytes(europe.id)),
        )
        # A fresh store with no local fallback reads only what the row holds.
        read_back = SupabaseMapStore(ttl_seconds=0).get_manifest(LIVE_MAP_ID)
        assert read_back.skins == europe.skins
        assert read_back.default_skin == europe.default_skin
        assert find_skin(read_back, "1901").id == "lamplit"
        assert find_skin(read_back, "default").id == europe.default_skin
    finally:
        writer.delete_map_pack(LIVE_MAP_ID)
        writer.close()
