"""The cached opening book follows edits to its map pack and never keeps a failed read (#1027)."""

import pytest
from domain.map_pack import GeometryLayer, OpeningDef, OpeningsLayer, StyleLayer
from engine.stats_extras import GameFactsCollector
from storage import map_store
from storage.map_store import LocalFileMapStore

ORDERS = ["F LON - NTH"]


@pytest.fixture
def store(tmp_path, monkeypatch):
    local = LocalFileMapStore(custom_dir=tmp_path)
    monkeypatch.setattr(map_store, "get_map_store", lambda: local)
    return local


def _save(store: LocalFileMapStore, map_id: str, name: str | None) -> None:
    source = "europe_1901"
    openings = (
        [OpeningDef(id="o1", power="ENGLAND", name=name, orders=ORDERS, approach="standard")]
        if name
        else []
    )
    store.save_map_pack(
        store.get_manifest(source).model_copy(
            update={"id": map_id, "skins": [], "default_skin": None}
        ),
        store.get_nodes(source),
        GeometryLayer.model_validate_json(store.get_geometry_bytes(source)),
        StyleLayer.model_validate_json(store.get_style_bytes(source)),
        OpeningsLayer(openings=openings),
    )


def _played(map_id: str) -> list[str]:
    """The names the War Ledger gives England for `ORDERS` on this map."""
    collector = GameFactsCollector(["ENGLAND"], "Spring", 1901)
    collector._saw_opening = True
    collector.facts["ENGLAND"].opening_orders = ORDERS
    return collector.openings(map_id)["ENGLAND"].names


def test_edited_openings_are_seen_without_clearing_a_cache(store):
    _save(store, "book_edit", "Old Name")
    assert _played("book_edit") == ["Old Name"]
    _save(store, "book_edit", "A Longer New Name")
    assert _played("book_edit") == ["A Longer New Name"]


def test_a_failed_read_is_retried_on_the_next_call(store, monkeypatch):
    _save(store, "book_retry", "Churchill Opening")
    read = store.get_openings_bytes

    def fail(map_id: str) -> bytes:
        raise RuntimeError("database unavailable")

    monkeypatch.setattr(store, "get_openings_bytes", fail)
    assert _played("book_retry") == []
    monkeypatch.setattr(store, "get_openings_bytes", read)
    assert _played("book_retry") == ["Churchill Opening"]


def test_a_map_with_no_openings_names_nothing(store):
    _save(store, "book_none", None)
    assert _played("book_none") == []
