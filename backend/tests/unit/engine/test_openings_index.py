"""Unit tests for matching a power's first-turn orders to book openings (`engine/openings_index.py`)."""

from domain.board import Unit, UnitType
from domain.game_state import GameState
from domain.orders import Order, OrderType
from engine.openings_index import canonical_orders, opening_names
from engine.topology.registry import get_topology

MAP_ID = "europe_1901"


def _move(unit: Unit, target: str, *, explicit: bool = True, via: bool = False) -> Order:
    return Order(
        unit_id=unit.id,
        power=unit.power,
        unit_type=unit.unit_type,
        origin=unit.province,
        origin_coast=unit.coast,
        order_type=OrderType.MOVE,
        target=target,
        via_convoy=via,
        is_explicit=explicit,
    )


def _snap(units: list[Unit], orders: dict[str, Order]) -> GameState:
    return GameState(
        game_id="t",
        season="Spring",
        year=1901,
        phase="Movement",
        units=units,
        orders=orders,
        ownership={},
    )


def _russia() -> list[Unit]:
    return [
        Unit(id="R_STP", power="RUSSIA", unit_type=UnitType.FLEET, province="STP", coast="SC"),
        Unit(id="R_MOS", power="RUSSIA", unit_type=UnitType.ARMY, province="MOS"),
        Unit(id="R_WAR", power="RUSSIA", unit_type=UnitType.ARMY, province="WAR"),
        Unit(id="R_SEV", power="RUSSIA", unit_type=UnitType.FLEET, province="SEV"),
    ]


def test_canonical_orders_writes_coasts_and_holds_unordered_units():
    units = _russia()
    orders = {"R_STP": _move(units[0], "BOT"), "R_MOS": _move(units[1], "UKR")}
    lines = canonical_orders(_snap(units, orders), "RUSSIA", get_topology(MAP_ID))
    assert lines == ["A MOS - UKR", "A WAR H", "F SEV H", "F STP/SC - BOT"]


def test_canonical_orders_is_empty_when_power_gave_no_explicit_order():
    units = _russia()
    orders = {"R_MOS": _move(units[1], "UKR", explicit=False)}
    assert canonical_orders(_snap(units, orders), "RUSSIA", get_topology(MAP_ID)) == []


def test_canonical_orders_drops_via_convoy_marker():
    army = Unit(id="E_LON", power="ENGLAND", unit_type=UnitType.ARMY, province="LON")
    snap = _snap([army], {"E_LON": _move(army, "NWY", via=True)})
    assert canonical_orders(snap, "ENGLAND", get_topology(MAP_ID)) == ["A LON - NWY"]


def test_opening_names_matches_book_and_reports_off_book_and_unplayed():
    england = ["A LVP - YOR", "F EDI - NWG", "F LON - NTH"]
    assert opening_names(MAP_ID, "ENGLAND", england) == ["Northern Opening, Yorkshire Variation"]
    assert opening_names(MAP_ID, "ENGLAND", ["A LVP H", "F EDI H", "F LON H"]) == []
    assert opening_names(MAP_ID, "ENGLAND", []) == []


def test_opening_names_returns_every_name_when_two_openings_share_orders():
    from engine.openings_index import _book

    by_orders: dict[tuple[str, frozenset[str]], list[str]] = {}
    for power, orders, name in _book(MAP_ID):
        by_orders.setdefault((power, orders), []).append(name)
    (power, orders), names = next((k, v) for k, v in by_orders.items() if len(v) > 1)
    assert opening_names(MAP_ID, power, sorted(orders)) == sorted(names)


def test_opening_names_unknown_map_has_no_book():
    assert opening_names("no_such_map", "ENGLAND", ["F LON - NTH"]) == []
