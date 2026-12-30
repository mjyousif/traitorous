"""The app's own rules agree with godip, which decides every phase (#774).

`engine/reachability` offers orders and `engine/validator` judges them, each with rules of its
own. A difference between them and the engine costs a player a turn or a unit, so every order
that could be written on these boards is held against all three.
"""

from collections import defaultdict
from collections.abc import Iterator
from itertools import zip_longest

import pytest
from domain.board import ProvinceType, Unit, UnitType
from domain.game_state import UnitMoveOptions
from domain.issues import IssueSeverity
from domain.orders import Order, OrderType
from engine.adjudicator.resolver import adjudicate_turn, compute_current_builds
from engine.adjustments import build_slot_id, validate_fleet_build_location
from engine.godip.protocol import adjudicate
from engine.reachability import compute_unit_options
from engine.topology.graph import split_province_code
from engine.topology.registry import get_topology
from engine.validator.orchestrator import validate_orders
from tests.unit.engine.adjudicator.helpers import _order, _unit

A, F = UnitType.ARMY, UnitType.FLEET

# The one deliberate difference: an army may be sent across seas, and a fleet may offer to carry
# one, where fleets are still missing on the way. The app lets such an order stand with one of
# these warnings, and the engine has the unit hold.
FLEETS_MISSING = (
    "Missing Fleet Convoy to ",
    "Disconnected Convoy Chain for ",
    "No Army in ",
)

# A coast that no board has a unit on.
NOBODY_THERE = "CLY"

MOVEMENT_BOARDS = {
    "opening": [f"{u.power} {u.engine_key}" for u in get_topology().initial_units()],
    "split coasts": [
        "FRANCE F SPA/NC",
        "FRANCE F MAO",
        "FRANCE A GAS",
        "ITALY F LYO",
        "RUSSIA F STP/SC",
        "RUSSIA F BAR",
        "TURKEY F BUL/EC",
        "TURKEY F CON",
        "TURKEY A GRE",
    ],
    "long convoys": [
        "ENGLAND A LON",
        "ENGLAND A YOR",
        "ENGLAND F NTH",
        "ENGLAND F ENG",
        "FRANCE F MAO",
        "FRANCE A PIC",
        "ITALY F WES",
        "GERMANY F HEL",
        "GERMANY A HOL",
    ],
    "fleets apart": [
        "FRANCE A SPA",
        "FRANCE F MAO",
        "ENGLAND F NAO",
        "ITALY F TYS",
        "ITALY A TUN",
        "ITALY A NAP",
        "TURKEY F AEG",
        "TURKEY A BUL",
        "TURKEY A SMY",
    ],
    "no fleet at sea": ["FRANCE A PIC", "FRANCE A BRE", "FRANCE F GAS", "GERMANY A MUN"],
}


def _units(board: list[str]) -> list[Unit]:
    """Units written like `RUSSIA F STP/SC`."""
    units = []
    for text in board:
        power, kind, place = text.split()
        province, coast = split_province_code(place)
        units.append(_unit(f"{power}_{kind}_{province}", power, UnitType(kind), province, coast))
    return units


def _written(order: Order) -> str:
    """An order as text, complete or not, to compare and to read in a failure."""
    target = f"{order.target}/{order.target_coast}" if order.target_coast else order.target
    parts = (order.origin, order.order_type.value, order.aux_unit_origin, target)
    via = " VIA" if order.via_convoy else ""
    return f"{order.unit_type.value} {' '.join(p for p in parts if p)}{via}"


def _near(province: str) -> set[str]:
    info = get_topology().provinces[province]
    fleet_adj = [
        split_province_code(code)[0] for codes in info.fleet_adj.values() for code in codes
    ]
    return {province, *info.army_adj, *fleet_adj}


def _movement_orders(unit: Unit, units: list[Unit]) -> Iterator[Order]:
    """Every order for `unit`: to anywhere, and for every other unit. Supports are only tried
    around the two units, and at one place far from most."""
    provinces = get_topology().provinces
    yield _order(unit, OrderType.HOLD)
    for order_type in (OrderType.MOVE, OrderType.SUPPORT, OrderType.CONVOY):
        yield _order(unit, order_type)
    for target, info in provinces.items():
        yield _order(unit, OrderType.MOVE, target)
        yield _order(unit, OrderType.MOVE, target, via_convoy=True)
        for coast in info.coasts if unit.unit_type == F else []:
            yield _order(unit, OrderType.MOVE, target, target_coast=coast)
    for other in units:
        yield _order(unit, OrderType.SUPPORT, aux=other.province)
        for target in _near(unit.province) | _near(other.province) | {"UKR"}:
            yield _order(unit, OrderType.SUPPORT, target, aux=other.province)
    if provinces[unit.province].type == ProvinceType.SEA:
        for origin in {u.province for u in units if u.unit_type == A} | {NOBODY_THERE}:
            for target in provinces:
                yield _order(unit, OrderType.CONVOY, target, aux=origin)


def _offered(unit: Unit, options: UnitMoveOptions) -> Iterator[Order]:
    """The orders a player can pick for `unit`."""
    yield _order(unit, OrderType.HOLD)
    for code in options.direct_moves:
        target, coast = split_province_code(code)
        yield _order(unit, OrderType.MOVE, target, target_coast=coast)
    for target in options.active_convoys + options.potential_convoys:
        yield _order(unit, OrderType.MOVE, target, via_convoy=True)
    for option in options.valid_supports:
        for target in [option.province] * option.hold + option.moves:
            yield _order(unit, OrderType.SUPPORT, target, aux=option.province)
    for origin, reach in options.convoy_targets.items():
        for target in reach.direct + reach.chained:
            yield _order(unit, OrderType.CONVOY, target, aux=origin)


def _legal(units: list[Unit], orders: list[Order]) -> set[str]:
    """The orders the engine takes on a board. Whether it takes one never depends on the others,
    so each round tries one for every unit."""
    left: dict[str, list[Order]] = defaultdict(list)
    for order in orders:
        left[order.unit_id].append(order)
    legal = set()
    for round_ in zip_longest(*left.values()):
        tried = [order for order in round_ if order]
        outcomes = adjudicate(get_topology(), units, tried, {}, "Spring", 1901, "Movement").units
        legal |= {_written(order) for order in tried if outcomes[order.unit_id].legal}
    return legal


@pytest.mark.parametrize("board", MOVEMENT_BOARDS)
def test_movement_orders(board):
    units = _units(MOVEMENT_BOARDS[board])
    options = compute_unit_options(units, {}, "Movement")
    offered = {_written(o) for unit in units for o in _offered(unit, options[unit.id])}
    orders = [order for unit in units for order in _movement_orders(unit, units)]
    legal = _legal(units, orders)
    accepted, fleets_missing = set(), []
    for order in orders:
        issues = validate_orders(units, {order.unit_id: order})
        if any(i.severity == IssueSeverity.ERROR for i in issues):
            continue
        accepted.add(_written(order))
        if any(i.title.startswith(FLEETS_MISSING) for i in issues) and not order.via_convoy:
            fleets_missing.append(order)

    assert sorted(offered - legal) == [], "offered, but the engine refuses them"
    assert sorted(legal - accepted) == [], "an ERROR, but the engine plays them"
    not_played = accepted - legal - {_written(order) for order in fleets_missing}
    assert sorted(not_played) == [], "no ERROR, but the engine refuses them"
    # Two ways to write a move are not offered, as the app has another for the same: an army's
    # convoy without "via", and a fleet's move to a split coast without the only one in reach.
    offered_otherwise = {text.removesuffix(" VIA").split("/")[0] for text in offered}
    assert sorted(legal - offered - offered_otherwise) == [], "legal, but not offered"

    # A warning says that fleets are missing, so with a fleet in every sea nothing is.
    taken = {u.province for u in units}
    others = [
        _unit(f"FLEET_{sea}", "TURKEY", F, sea)
        for sea in get_topology().sea_neighbors.keys() - taken
    ]
    others.append(_unit("ARMY", "TURKEY", A, NOBODY_THERE))
    impossible = {_written(order) for order in fleets_missing} - _legal(
        units + others, fleets_missing
    )
    assert sorted(impossible) == [], "only a warning, but no fleets could make them work"


# Where the units that each scene dislodges may go, and how it dislodges them.
RETREAT_SCENES = {
    # A fleet that can reach both coasts of SPA, one that can reach both of BUL, and one of STP's.
    "to split coasts": (
        {
            "MAO": "BRE ENG GAS NAF POR SPA/NC SPA/SC WES",
            "CON": "AEG BUL/EC BUL/SC SMY",
            "BOT": "FIN LVN STP/SC",
        },
        ["FRANCE F MAO", "ENGLAND F IRI - MAO", "ENGLAND F NAO S IRI - MAO"],
        ["TURKEY F CON", "RUSSIA F BLA - CON", "RUSSIA A ANK S BLA - CON"],
        ["RUSSIA F BOT", "GERMANY F BAL - BOT", "GERMANY F SWE S BAL - BOT"],
    ),
    "from split coasts": (
        {"STP": "BAR NWY", "SPA": "LYO MAO MAR WES"},
        ["RUSSIA F STP/NC", "GERMANY A FIN - STP", "GERMANY A LVN S FIN - STP"],
        ["FRANCE F SPA/SC", "ITALY A POR - SPA", "ITALY A GAS S POR - SPA"],
    ),
    "around a standoff": (
        {"MUN": "BER KIE SIL"},
        ["GERMANY A MUN", "FRANCE A BUR - MUN", "FRANCE A RUH S BUR - MUN", "ITALY A TYR"],
        ["AUSTRIA A VIE - BOH", "RUSSIA A GAL - BOH"],
    ),
}


def _scene(texts: list[str]) -> tuple[list[Unit], dict[str, Order]]:
    """Units and orders written like `FRANCE A PAR S BUR - MUN`, or without one to hold."""
    units, orders = [], {}
    for text in texts:
        words = text.split()
        [unit] = _units([" ".join(words[:3])])
        match words[3:]:
            case ["S", aux, "-", target]:
                order = _order(unit, OrderType.SUPPORT, target, aux=aux)
            case ["-", target]:
                order = _order(unit, OrderType.MOVE, target)
            case _:
                order = _order(unit, OrderType.HOLD)
        units.append(unit)
        orders[unit.id] = order
    return units, orders


@pytest.mark.parametrize("scene", RETREAT_SCENES)
def test_retreat_orders(scene):
    expected, *attacks = RETREAT_SCENES[scene]
    topology = get_topology()
    before, attack = _scene([text for part in attacks for text in part])
    result = adjudicate_turn(before, attack, {}, "Spring", 1901, "Movement")
    units, retreats = result.new_units, result.retreats
    options = compute_unit_options(units, {}, "Retreats", retreats=retreats)
    dislodged = [u for u in units if u.is_dislodged]
    assert {u.province: " ".join(options[u.id].direct_moves) for u in dislodged} == expected

    def survives(unit: Unit, order: Order) -> bool:
        after = adjudicate_turn(
            units, {unit.id: order}, {}, "Spring", 1901, "Retreats", retreats=retreats
        )
        return unit.id in {u.id for u in after.new_units}

    def has_error(unit: Unit, order: Order) -> bool:
        issues = validate_orders(units, {unit.id: order}, phase="Retreats", retreats=retreats)
        return any(i.severity == IssueSeverity.ERROR for i in issues)

    for unit in dislodged:
        every_order = [
            _order(unit, OrderType.RETREAT, target, target_coast=coast)
            for target, info in topology.provinces.items()
            for coast in [None, *(info.coasts if unit.unit_type == F else [])]
        ]
        offered = {
            _written(_order(unit, OrderType.RETREAT, target, target_coast=coast))
            for target, coast in map(split_province_code, options[unit.id].direct_moves)
        }
        assert offered
        assert {_written(o) for o in every_order if survives(unit, o)} == offered
        assert {_written(o) for o in every_order if not has_error(unit, o)} == offered

        disband = _order(unit, OrderType.DISBAND)
        assert not survives(unit, disband)
        assert not has_error(unit, disband)


# Russia may build two units, France none, and Turkey has to disband two.
WINTER_UNITS = _units(
    ["RUSSIA A WAR", "RUSSIA F SEV", "FRANCE A PAR", "FRANCE F BRE"]
    + ["TURKEY F BLA", "TURKEY A CON", "TURKEY A ARM"]
)
WINTER_CENTERS = {
    **dict.fromkeys(["WAR", "SEV", "MOS", "STP"], "RUSSIA"),
    **dict.fromkeys(["PAR", "BRE"], "FRANCE"),
    "CON": "TURKEY",
}


def _winter(order: Order) -> tuple[list[str], set[str], bool]:
    """What one winter order builds, whom it leaves on the board, and whether it is an ERROR."""
    builds = compute_current_builds(WINTER_UNITS, WINTER_CENTERS)
    orders = {order.unit_id: order}
    after = adjudicate_turn(
        WINTER_UNITS, orders, WINTER_CENTERS, "Winter", 1901, "Adjustments"
    ).new_units
    before = {u.id for u in WINTER_UNITS}
    issues = validate_orders(WINTER_UNITS, orders, phase="Adjustments", builds=builds)
    return (
        [u.engine_key for u in after if u.id not in before],
        before & {u.id for u in after},
        any(i.severity == IssueSeverity.ERROR for i in issues),
    )


@pytest.mark.parametrize("power", ["RUSSIA", "FRANCE"])
def test_build_orders(power):
    provinces = get_topology().provinces
    homes = compute_current_builds(WINTER_UNITS, WINTER_CENTERS)[power]["homes"]
    legal, accepted = set(), set()
    for home, info in provinces.items():
        for kind in (A, F):
            for coast in [None, *(info.coasts if kind == F else [])]:
                slot = _unit(build_slot_id(power, home), power, kind, home, coast)
                built, _, has_error = _winter(_order(slot, OrderType.BUILD))
                legal.update(built)
                # The API takes no build outside a slot, nor a fleet where this says no.
                if home in homes and (
                    kind == A or validate_fleet_build_location(info, home, coast) is None
                ):
                    assert not has_error
                    accepted.add(slot.engine_key)
    assert legal == accepted
    assert legal == ({"A MOS", "A STP", "F STP/NC", "F STP/SC"} if power == "RUSSIA" else set())


def test_waive_and_disband_orders():
    waive = _order(_unit("BUILD_RUSSIA_STP", "RUSSIA", A, "STP"), OrderType.WAIVE)
    built, _, has_error = _winter(waive)
    assert not built
    assert not has_error

    for unit in WINTER_UNITS:
        _, left, has_error = _winter(_order(unit, OrderType.DISBAND))
        assert (unit.id not in left) == (unit.power == "TURKEY")
        assert has_error == (unit.id in left)
