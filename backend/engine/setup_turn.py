"""The Setup turn of a game whose players pick their starting forces (issue #293).

Such a game starts with an empty board in a Winter Adjustments the year before the map's start
year. The `diplomacy` engine then owes each country one build per home centre, so every player
builds an army or fleet in each of their home centres, with the usual build slots. A player may
also waive a centre and start a unit short.

A slot nobody decided (the server's default, a non-explicit WAIVE) gets the map's usual unit for
that centre, so a country without a player, or a player who never picked, starts as in a
classic game. Only an explicit Waive leaves a centre empty.
"""

from domain.board import PowerId, Unit
from domain.orders import Order, OrderType
from engine.topology.board import BoardTopology


def is_setup_turn(season: str, year: int, phase: str, topology: BoardTopology) -> bool:
    """Whether a turn is a Setup turn: adjustments before the map's first year."""
    return phase == "Adjustments" and season == "Winter" and year < topology.start_year


def setup_turn_of(topology: BoardTopology) -> tuple[str, int, str]:
    """The (season, year, phase) a Setup game starts on."""
    return "Winter", topology.start_year - 1, "Adjustments"


def standard_units_by_home(topology: BoardTopology) -> dict[str, Unit]:
    """The map's usual starting unit in each home centre, keyed by province."""
    return {u.province: u for u in topology.initial_units()}


def can_choose_starting_forces(topology: BoardTopology) -> bool:
    """Whether a map can play a Setup turn: every usual starting unit stands in a home centre of
    its own country, so building one unit per home centre can give the classic start back."""
    provinces = topology.provinces
    return all(
        (prov := provinces.get(u.province)) is not None
        and prov.is_supply_center
        and prov.home_power == u.power
        for u in topology.initial_units()
    )


def fill_unpicked_setup_slots(
    orders: dict[str, Order], topology: BoardTopology, power: PowerId | None = None
) -> dict[str, Order]:
    """The orders a Setup turn resolves with: each undecided build slot (of `power`, or of every
    country) builds the map's usual unit for its centre. An explicit Waive and every chosen
    build are kept as they are.

    Finalizing confirms a player's orders, so it fills their undecided slots first: otherwise
    the confirmed default would read as a chosen Waive."""
    standard = standard_units_by_home(topology)
    filled = dict(orders)
    for slot_id, order in orders.items():
        if not slot_id.startswith("BUILD_") or order.is_explicit:
            continue
        if power is not None and order.power != power:
            continue
        if order.order_type != OrderType.WAIVE:
            continue
        unit = standard.get(order.origin or "")
        if unit is None or unit.power != order.power:
            continue
        filled[slot_id] = order.model_copy(
            update={
                "order_type": OrderType.BUILD,
                "unit_type": unit.unit_type,
                "origin_coast": unit.coast,
            }
        )
    return filled
