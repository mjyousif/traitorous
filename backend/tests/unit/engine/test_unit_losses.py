"""Units a phase takes from a player who never ordered them to disband (#982)."""

from domain.board import UnitType
from domain.orders import OrderType, UnitLossReason
from engine.adjudicator.resolver import adjudicate_turn
from engine.unit_losses import find_unit_losses
from tests.unit.engine.adjudicator.helpers import _order, _unit

A, F = UnitType.ARMY, UnitType.FLEET


def _losses(units, orders, ownership, season, phase, retreats=None):
    result = adjudicate_turn(units, orders, ownership, season, 1901, phase, retreats=retreats)
    found = find_unit_losses(units, orders, result, season, 1901, phase)
    return {(loss.power, loss.province): loss.reason for loss in found}


def test_a_dislodged_unit_with_no_retreat_is_a_loss_and_one_with_a_retreat_is_not_yet():
    par = _unit("FRA_A_PAR", "FRANCE", A, "PAR")
    mar = _unit("FRA_A_MAR", "FRANCE", A, "MAR")
    bur = _unit("GER_A_BUR", "GERMANY", A, "BUR")
    blockers = [_unit(f"ENG_A_{p}", "ENGLAND", A, p) for p in ("PIC", "BEL", "RUH", "MUN", "GAS")]

    def attack(extra):
        units = [par, mar, bur, *extra]
        orders = {u.id: _order(u) for u in units}
        orders[par.id] = _order(par, OrderType.MOVE, target="BUR")
        orders[mar.id] = _order(mar, OrderType.SUPPORT, target="BUR", aux="PAR")
        return _losses(units, orders, {"PAR": "FRANCE"}, "Spring", "Movement")

    assert attack(blockers) == {("GERMANY", "BUR"): UnitLossReason.NO_RETREAT}
    assert attack([]) == {}


def _dislodged(uid, power, province):
    unit = _unit(uid, power, A, province)
    unit.is_dislodged = True
    return unit


def test_retreats_tell_apart_a_collision_an_unordered_unit_and_a_chosen_disband():
    bur = _dislodged("FRA_A_BUR", "FRANCE", "BUR")
    mar = _dislodged("FRA_A_MAR", "FRANCE", "MAR")
    boh = _dislodged("AUS_A_BOH", "AUSTRIA", "BOH")
    tyr = _dislodged("ITA_A_TYR", "ITALY", "TYR")
    units = [bur, mar, boh, tyr]
    unordered = _order(boh, OrderType.DISBAND)
    unordered.is_explicit = False
    orders = {
        bur.id: _order(bur, OrderType.RETREAT, target="GAS"),
        mar.id: _order(mar, OrderType.RETREAT, target="GAS"),
        boh.id: unordered,
        tyr.id: _order(tyr, OrderType.DISBAND),
    }
    retreats = {
        "FRANCE": {"A BUR": ["GAS"], "A MAR": ["GAS"]},
        "AUSTRIA": {"A BOH": ["VIE"]},
        "ITALY": {"A TYR": ["VEN"]},
    }

    assert _losses(units, orders, {}, "Spring", "Retreats", retreats) == {
        ("FRANCE", "BUR"): UnitLossReason.RETREAT_FAILED,
        ("FRANCE", "MAR"): UnitLossReason.RETREAT_FAILED,
        ("AUSTRIA", "BOH"): UnitLossReason.NO_ORDER,
    }


def test_winter_counts_only_the_disbands_the_game_picked():
    par = _unit("FRA_A_PAR", "FRANCE", A, "PAR")
    ber = _unit("FRA_A_BER", "FRANCE", A, "BER")
    mos = _unit("FRA_A_MOS", "FRANCE", A, "MOS")
    units = [par, ber, mos]
    orders = {u.id: _order(u) for u in units}
    orders[ber.id] = _order(ber, OrderType.DISBAND)

    # One centre and three units: Berlin goes by choice, and the game takes Moscow, farthest away.
    assert _losses(units, orders, {"PAR": "FRANCE"}, "Winter", "Adjustments") == {
        ("FRANCE", "MOS"): UnitLossReason.WINTER
    }
