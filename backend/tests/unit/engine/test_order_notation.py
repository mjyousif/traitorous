"""Movement orders in short notation, the text openings and move counts are stored under."""

import pytest
from domain.board import UnitType
from domain.orders import OrderType
from engine.order_notation import movement_notation
from tests.unit.engine.adjudicator.helpers import _order, _unit

A, F = UnitType.ARMY, UnitType.FLEET
PAR = _unit("FRA_A_PAR", "FRANCE", A, "PAR")
BUR = _unit("FRA_A_BUR", "FRANCE", A, "BUR")
BRE = _unit("FRA_F_BRE", "FRANCE", F, "BRE")
MAO = _unit("FRA_F_MAO", "FRANCE", F, "MAO")
STP = _unit("RUS_F_STP", "RUSSIA", F, "STP", coast="SC")
BOARD = {u.province: u for u in (PAR, BUR, BRE, MAO, STP)}


@pytest.mark.parametrize(
    "order, expected",
    [
        (_order(PAR), "A PAR H"),
        (_order(PAR, OrderType.MOVE, "BUR"), "A PAR - BUR"),
        # Nothing tells a convoyed move apart.
        (_order(PAR, OrderType.MOVE, "BRE", via_convoy=True), "A PAR - BRE"),
        (_order(MAO, OrderType.MOVE, "SPA", target_coast="NC"), "F MAO - SPA/NC"),
        (_order(STP, OrderType.MOVE, "BOT"), "F STP/SC - BOT"),
        # Support to hold names only the supported unit; support to move adds its destination.
        (_order(BUR, OrderType.SUPPORT, "PAR", aux="PAR"), "A BUR S A PAR"),
        (_order(BUR, OrderType.SUPPORT, "GAS", aux="PAR"), "A BUR S A PAR - GAS"),
        # The supported unit's type and coast come from the board.
        (_order(MAO, OrderType.SUPPORT, "BRE", aux="BRE"), "F MAO S F BRE"),
        (_order(PAR, OrderType.SUPPORT, "STP", aux="STP"), "A PAR S F STP/SC"),
        # With nothing on the board there, it is taken for an army.
        (_order(MAO, OrderType.SUPPORT, "POR", aux="POR"), "F MAO S A POR"),
        (_order(MAO, OrderType.CONVOY, "BRE", aux="POR"), "F MAO C A POR - BRE"),
    ],
)
def test_movement_orders(order, expected):
    assert movement_notation(order, BOARD) == expected


@pytest.mark.parametrize(
    "order",
    [
        _order(PAR, OrderType.MOVE),
        _order(BUR, OrderType.SUPPORT, "PAR"),
        # A support with no destination is a draft, never a support to hold (#771).
        _order(BUR, OrderType.SUPPORT, aux="PAR"),
        _order(MAO, OrderType.CONVOY, aux="POR"),
        _order(MAO, OrderType.CONVOY, "BRE"),
        # Orders of the other phases have no place in an opening.
        _order(PAR, OrderType.RETREAT, "GAS"),
        _order(PAR, OrderType.DISBAND),
        _order(PAR, OrderType.WAIVE),
    ],
)
def test_incomplete_and_other_orders_have_no_notation(order):
    assert movement_notation(order, BOARD) is None
