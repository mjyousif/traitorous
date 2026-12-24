"""Which book opening a power played: its first-turn orders matched against the map pack's openings.

Orders are compared as the adjudicator writes them (`A VEN - TYR`, `F STP/SC - BOT`,
`A MAR S A PAR - BUR`, `A VEN H`), the same text `openings.json` uses, so a played turn and a
book opening line up without parsing either side.
"""

from functools import lru_cache

from domain.board import PowerId, Unit
from domain.game_state import GameState
from domain.map_pack import OpeningsLayer
from domain.orders import Order, OrderType
from engine.adjudicator.translator import order_to_diplomacy_str
from engine.topology.board import BoardTopology
from storage import map_store

_VIA_SUFFIX = " VIA"

Book = tuple[tuple[str, frozenset[str], str], ...]


def canonical_orders(snap: GameState, power: PowerId, topology: BoardTopology) -> list[str]:
    """`power`'s orders in `snap`, sorted, with an unordered unit written as a hold.

    Empty when the power gave no explicit order at all, so a turn nobody played never counts
    as an all-hold opening.
    """
    units = [u for u in snap.units if u.power == power and not u.is_dislodged]
    orders = [snap.orders.get(u.id) for u in units]
    if not any(o is not None and o.is_explicit for o in orders):
        return []
    units_by_prov = {u.province: u for u in snap.units if not u.is_dislodged}
    lines: list[str] = []
    for unit, order in zip(units, orders, strict=True):
        text = order_to_diplomacy_str(order or _hold(unit), units_by_prov, topology)
        if text is None:
            text = order_to_diplomacy_str(_hold(unit), units_by_prov, topology)
        if text:
            lines.append(text.removesuffix(_VIA_SUFFIX))
    return sorted(lines)


def _hold(unit: Unit) -> Order:
    return Order(
        unit_id=unit.id,
        power=unit.power,
        unit_type=unit.unit_type,
        origin=unit.province,
        origin_coast=unit.coast,
        order_type=OrderType.HOLD,
    )


@lru_cache(maxsize=16)
def _book(map_id: str, version: str) -> Book:
    """The openings of one version of a map pack. A failed read raises, so it is not cached."""
    layer = OpeningsLayer.model_validate_json(map_store.get_map_store().get_openings_bytes(map_id))
    return tuple((o.power, frozenset(o.orders), o.name) for o in layer.openings)


def opening_book(map_id: str) -> Book:
    """Every book opening on a map as `(power, orders, name)`; empty if the map has none or they
    cannot be read right now. Fetch it once, then match each power against it."""
    try:
        return _book(map_id, map_store.get_map_store().get_pack_version(map_id))
    except Exception:  # noqa: BLE001 - a map without readable openings just has no book
        return ()


def opening_names(book: Book, power: PowerId, orders: list[str]) -> list[str]:
    """The book openings `orders` follow: the most specific match, every name when two openings
    share the same orders. Empty when the turn is off-book or was not played."""
    if not orders:
        return []
    played = set(orders)
    matches = [(len(line), name) for p, line, name in book if p == power and line <= played]
    if not matches:
        return []
    best = max(size for size, _ in matches)
    return sorted(name for size, name in matches if size == best)
