"""A support order names a unit that exists and could make the supported move (#772).

Each case is also run through the bare `diplomacy` engine, which drops an illegal support
when the orders are set, so the validator's ERROR and the engine's verdict stay in step.
"""

import pytest
from domain.board import UnitType
from domain.issues import IssueCode, IssueSeverity
from domain.orders import OrderType
from engine.adjudicator.resolver import create_diplomacy_game
from engine.adjudicator.translator import order_to_diplomacy_str
from engine.validator.orchestrator import validate_orders
from tests.unit.engine.adjudicator.helpers import _order, _unit

A, F = UnitType.ARMY, UnitType.FLEET


def _support(supporter, aux, target):
    return _order(supporter, OrderType.SUPPORT, target=target, aux=aux)


def _issues_for(units, orders, power):
    return [i for i in validate_orders(units, orders) if i.power == power]


def _errors(issues):
    return [i for i in issues if i.severity == IssueSeverity.ERROR]


def _engine_keeps(units, order):
    """Whether the `diplomacy` engine accepts `order` once it is set for its power."""
    game = create_diplomacy_game(units, {}, "Spring", 1901, "Movement")
    text = order_to_diplomacy_str(order, {u.province: u for u in units})
    game.set_orders(order.power, [text])
    return bool(game.get_orders(order.power))


# --- Supports the engine drops: the validator must report an ERROR -----------------------


def _fleet_inland():
    sup = _unit("FRA_A_BUR", "FRANCE", A, "BUR")
    mar = _unit("ITA_F_MAR", "ITALY", F, "MAR")
    return [sup, mar], _support(sup, "MAR", "PAR")


def _army_not_adjacent():
    sup = _unit("FRA_A_BUR", "FRANCE", A, "BUR")
    mun = _unit("GER_A_MUN", "GERMANY", A, "MUN")
    return [sup, mun], _support(sup, "MUN", "PAR")


def _fleet_wrong_coast():
    sup = _unit("FRA_F_MAR", "FRANCE", F, "MAR")
    spa = _unit("FRA_F_SPA", "FRANCE", F, "SPA", coast="NC")
    return [sup, spa], _support(sup, "SPA", "LYO")


def _convoy_without_fleets():
    sup = _unit("FRA_A_BEL", "FRANCE", A, "BEL")
    lon = _unit("ENG_A_LON", "ENGLAND", A, "LON")
    return [sup, lon], _support(sup, "LON", "HOL")


def _hold_unoccupied():
    sup = _unit("FRA_A_BUR", "FRANCE", A, "BUR")
    return [sup], _support(sup, "PAR", "PAR")


def _move_from_unoccupied():
    sup = _unit("FRA_A_BUR", "FRANCE", A, "BUR")
    return [sup], _support(sup, "PAR", "PIC")


ILLEGAL = {
    "fleet_inland": _fleet_inland,
    "army_not_adjacent": _army_not_adjacent,
    "fleet_wrong_coast": _fleet_wrong_coast,
    "convoy_without_fleets": _convoy_without_fleets,
    "hold_unoccupied": _hold_unoccupied,
    "move_from_unoccupied": _move_from_unoccupied,
}


@pytest.mark.parametrize("case", ILLEGAL)
def test_impossible_supported_move_is_an_error(case):
    units, order = ILLEGAL[case]()
    errors = _errors(_issues_for(units, {order.unit_id: order}, order.power))
    assert [e.code for e in errors] == [IssueCode.ILLEGAL_SUPPORT]
    assert errors[0].unit_ids == [order.unit_id]


@pytest.mark.parametrize("case", ILLEGAL)
def test_engine_drops_the_same_supports(case):
    units, order = ILLEGAL[case]()
    assert not _engine_keeps(units, order)


def test_impossible_supported_move_replaces_the_foreign_info_note():
    """A foreign unit that cannot make the move gets the ERROR alone, not the INFO reminder too."""
    units, order = _fleet_inland()
    issues = _issues_for(units, {order.unit_id: order}, "FRANCE")
    assert [(i.severity, i.code) for i in issues] == [
        (IssueSeverity.ERROR, IssueCode.ILLEGAL_SUPPORT)
    ]
    assert "Marseilles" in issues[0].message and "Paris" in issues[0].message


def test_convoy_that_needs_the_supporting_fleet_is_an_error():
    """A fleet cannot both support a convoyed move and carry it, so it counts as no chain."""
    nth = _unit("ENG_F_NTH", "ENGLAND", F, "NTH")
    lon = _unit("ENG_A_LON", "ENGLAND", A, "LON")
    order = _support(nth, "LON", "BEL")
    errors = _errors(_issues_for([nth, lon], {order.unit_id: order}, "ENGLAND"))
    assert [e.code for e in errors] == [IssueCode.ILLEGAL_SUPPORT]


# --- Supports the engine keeps: no ERROR, the old notes stay ----------------------------


def test_valid_foreign_supported_move_stays_info():
    sup = _unit("FRA_A_BUR", "FRANCE", A, "BUR")
    mun = _unit("GER_A_MUN", "GERMANY", A, "MUN")
    order = _support(sup, "MUN", "RUH")
    issues = _issues_for([sup, mun], {order.unit_id: order}, "FRANCE")
    assert [(i.severity, i.code) for i in issues] == [
        (IssueSeverity.INFO, IssueCode.UNMATCHED_SUPPORT)
    ]
    assert _engine_keeps([sup, mun], order)


def test_valid_friendly_split_coast_support():
    sup = _unit("FRA_F_MAR", "FRANCE", F, "MAR")
    spa = _unit("FRA_F_SPA", "FRANCE", F, "SPA", coast="SC")
    order = _support(sup, "SPA", "LYO")
    units = [sup, spa]
    assert _engine_keeps(units, order)

    matched = {order.unit_id: order, spa.id: _order(spa, OrderType.MOVE, target="LYO")}
    assert _issues_for(units, matched, "FRANCE") == []

    unmatched = {order.unit_id: order, spa.id: _order(spa)}
    issues = _issues_for(units, unmatched, "FRANCE")
    assert [(i.severity, i.code) for i in issues] == [
        (IssueSeverity.WARNING, IssueCode.UNMATCHED_SUPPORT)
    ]


@pytest.mark.parametrize("fleet_power", ["ENGLAND", "GERMANY"])
def test_valid_convoyed_support(fleet_power):
    """A fleet of any power on the board can carry the supported army."""
    sup = _unit("FRA_A_BEL", "FRANCE", A, "BEL")
    lon = _unit("ENG_A_LON", "ENGLAND", A, "LON")
    nth = _unit("X_F_NTH", fleet_power, F, "NTH")
    order = _support(sup, "LON", "HOL")
    units = [sup, lon, nth]
    issues = _issues_for(units, {order.unit_id: order}, "FRANCE")
    assert [(i.severity, i.code) for i in issues] == [
        (IssueSeverity.INFO, IssueCode.UNMATCHED_SUPPORT)
    ]
    assert _engine_keeps(units, order)


def test_supporting_fleet_with_another_convoy_route_is_valid():
    nth = _unit("ENG_F_NTH", "ENGLAND", F, "NTH")
    eng = _unit("ENG_F_ENG", "ENGLAND", F, "ENG")
    lon = _unit("ENG_A_LON", "ENGLAND", A, "LON")
    order = _support(nth, "LON", "BEL")
    issues = _issues_for([nth, eng, lon], {order.unit_id: order}, "ENGLAND")
    assert _errors(issues) == []
