"""Parity and secrecy tests for via_convoy on adjacent moves, fleets, inland armies, and swaps."""

from diplomacy import Game
from domain.board import Unit, UnitType
from domain.issues import IssueCode, IssueSeverity
from domain.orders import Order, OrderType
from engine.adjudicator.translator import order_to_diplomacy_str
from engine.validator.orchestrator import validate_orders


def _unit(uid: str, power: str, unit_type: UnitType, province: str) -> Unit:
    return Unit(id=uid, power=power, unit_type=unit_type, province=province)


def _move(unit: Unit, target: str, *, via_convoy: bool = False, is_explicit: bool = True) -> Order:
    return Order(
        unit_id=unit.id,
        power=unit.power,
        unit_type=unit.unit_type,
        origin=unit.province,
        order_type=OrderType.MOVE,
        target=target,
        via_convoy=via_convoy,
        is_explicit=is_explicit,
    )


def _hold(unit: Unit, *, is_explicit: bool = True) -> Order:
    return Order(
        unit_id=unit.id,
        power=unit.power,
        unit_type=unit.unit_type,
        origin=unit.province,
        order_type=OrderType.HOLD,
        is_explicit=is_explicit,
    )


def _convoy(unit: Unit, army_origin: str, target: str) -> Order:
    return Order(
        unit_id=unit.id,
        power=unit.power,
        unit_type=unit.unit_type,
        origin=unit.province,
        order_type=OrderType.CONVOY,
        aux_unit_origin=army_origin,
        target=target,
        is_explicit=True,
    )


def _diplomacy_kept_orders(
    units: list[Unit], orders: dict[str, Order]
) -> tuple[dict[str, list[str]], Game]:
    game = Game()
    game.clear_units()
    by_power: dict[str, list[str]] = {}
    by_prov = {u.province: u for u in units}
    for u in units:
        by_power.setdefault(u.power, []).append(f"{u.unit_type.value} {u.province}")
    for power, unit_strs in by_power.items():
        game.set_units(power, unit_strs)
    for power in by_power:
        order_strs = [
            s
            for u in units
            if u.power == power
            for s in [order_to_diplomacy_str(orders[u.id], by_prov)]
            if s
        ]
        game.set_orders(power, order_strs)
    return {power: game.get_orders(power) for power in by_power}, game


def test_adjacent_coastal_via_without_sea_fleet_is_error_and_dropped_by_engine():
    pic = _unit("FRA_A_PIC", "FRANCE", UnitType.ARMY, "PIC")
    orders = {pic.id: _move(pic, "BRE", via_convoy=True)}

    issues = validate_orders([pic], orders, target_power="FRANCE")
    assert len(issues) == 1
    assert issues[0].severity == IssueSeverity.ERROR
    assert issues[0].code == IssueCode.ILLEGAL_MOVE

    kept, _ = _diplomacy_kept_orders([pic], orders)
    assert kept["FRANCE"] == []


def test_adjacent_coastal_via_with_idle_friendly_fleet_warns_broken_convoy():
    pic = _unit("FRA_A_PIC", "FRANCE", UnitType.ARMY, "PIC")
    eng = _unit("FRA_F_ENG", "FRANCE", UnitType.FLEET, "ENG")
    orders = {
        pic.id: _move(pic, "BRE", via_convoy=True),
        eng.id: _hold(eng),
    }

    issues = validate_orders([pic, eng], orders, target_power="FRANCE")
    assert len(issues) == 1
    assert issues[0].severity == IssueSeverity.WARNING
    assert issues[0].code == IssueCode.BROKEN_CONVOY

    kept, _ = _diplomacy_kept_orders([pic, eng], orders)
    assert "A PIC - BRE VIA" in kept["FRANCE"]


def test_adjacent_coastal_via_with_foreign_fleet_emits_info_only():
    pic = _unit("FRA_A_PIC", "FRANCE", UnitType.ARMY, "PIC")
    eng = _unit("ENG_F_ENG", "ENGLAND", UnitType.FLEET, "ENG")
    orders = {
        pic.id: _move(pic, "BRE", via_convoy=True),
        eng.id: _hold(eng),
    }

    issues = validate_orders([pic, eng], orders, target_power="FRANCE")
    assert len(issues) == 1
    assert issues[0].severity == IssueSeverity.INFO
    assert issues[0].code == IssueCode.BROKEN_CONVOY


def test_adjacent_coastal_via_with_active_convoy_has_no_issues_and_succeeds():
    pic = _unit("FRA_A_PIC", "FRANCE", UnitType.ARMY, "PIC")
    eng = _unit("FRA_F_ENG", "FRANCE", UnitType.FLEET, "ENG")
    orders = {
        pic.id: _move(pic, "BRE", via_convoy=True),
        eng.id: _convoy(eng, "PIC", "BRE"),
    }

    issues = validate_orders([pic, eng], orders, target_power="FRANCE")
    assert issues == []

    _, game = _diplomacy_kept_orders([pic, eng], orders)
    game.process()
    assert "A BRE" in game.get_units("FRANCE")


def test_fleet_and_inland_army_via_convoy_emit_error_and_are_dropped():
    nth = _unit("ENG_F_NTH", "ENGLAND", UnitType.FLEET, "NTH")
    mun = _unit("GER_A_MUN", "GERMANY", UnitType.ARMY, "MUN")
    orders_f = {nth.id: _move(nth, "ENG", via_convoy=True)}
    orders_a = {mun.id: _move(mun, "BOH", via_convoy=True)}

    issues_f = validate_orders([nth], orders_f, target_power="ENGLAND")
    assert len(issues_f) == 1
    assert issues_f[0].severity == IssueSeverity.ERROR
    assert issues_f[0].code == IssueCode.ILLEGAL_MOVE
    assert _diplomacy_kept_orders([nth], orders_f)[0]["ENGLAND"] == []

    issues_a = validate_orders([mun], orders_a, target_power="GERMANY")
    assert len(issues_a) == 1
    assert issues_a[0].severity == IssueSeverity.ERROR
    assert issues_a[0].code == IssueCode.ILLEGAL_MOVE
    assert _diplomacy_kept_orders([mun], orders_a)[0]["GERMANY"] == []


def test_direct_swap_with_active_convoy_and_via_false_has_no_self_bounce_warning():
    bre = _unit("FRA_A_BRE", "FRANCE", UnitType.ARMY, "BRE")
    pic = _unit("FRA_A_PIC", "FRANCE", UnitType.ARMY, "PIC")
    eng = _unit("FRA_F_ENG", "FRANCE", UnitType.FLEET, "ENG")
    orders = {
        bre.id: _move(bre, "PIC", via_convoy=False),
        pic.id: _move(pic, "BRE", via_convoy=False),
        eng.id: _convoy(eng, "BRE", "PIC"),
    }

    issues = validate_orders([bre, pic, eng], orders, target_power="FRANCE")
    assert not any(i.code == IssueCode.SELF_BOUNCE for i in issues)

    _, game = _diplomacy_kept_orders([bre, pic, eng], orders)
    game.process()
    assert {"A PIC", "A BRE", "F ENG"} <= set(game.get_units("FRANCE"))


def test_direct_swap_with_via_true_but_idle_fleet_warns_broken_convoy_and_self_bounce():
    bre = _unit("FRA_A_BRE", "FRANCE", UnitType.ARMY, "BRE")
    pic = _unit("FRA_A_PIC", "FRANCE", UnitType.ARMY, "PIC")
    eng = _unit("FRA_F_ENG", "FRANCE", UnitType.FLEET, "ENG")
    orders = {
        bre.id: _move(bre, "PIC", via_convoy=True),
        pic.id: _move(pic, "BRE", via_convoy=False),
        eng.id: _hold(eng),
    }

    issues = validate_orders([bre, pic, eng], orders, target_power="FRANCE")
    codes = {i.code for i in issues}
    assert IssueCode.BROKEN_CONVOY in codes
    assert IssueCode.SELF_BOUNCE in codes

    _, game = _diplomacy_kept_orders([bre, pic, eng], orders)
    game.process()
    assert {"A BRE", "A PIC", "F ENG"} <= set(game.get_units("FRANCE"))


def test_direct_swap_does_not_inspect_foreign_convoy_orders():
    bre = _unit("FRA_A_BRE", "FRANCE", UnitType.ARMY, "BRE")
    pic = _unit("FRA_A_PIC", "FRANCE", UnitType.ARMY, "PIC")
    eng = _unit("ENG_F_ENG", "ENGLAND", UnitType.FLEET, "ENG")
    orders_with_convoy = {
        bre.id: _move(bre, "PIC", via_convoy=False),
        pic.id: _move(pic, "BRE", via_convoy=False),
        eng.id: _convoy(eng, "BRE", "PIC"),
    }
    orders_with_hold = {
        bre.id: _move(bre, "PIC", via_convoy=False),
        pic.id: _move(pic, "BRE", via_convoy=False),
        eng.id: _hold(eng),
    }

    issues_convoy = validate_orders([bre, pic, eng], orders_with_convoy, target_power="FRANCE")
    issues_hold = validate_orders([bre, pic, eng], orders_with_hold, target_power="FRANCE")
    assert [(i.code, i.severity, i.title) for i in issues_convoy] == [
        (i.code, i.severity, i.title) for i in issues_hold
    ]
    assert any(i.code == IssueCode.SELF_BOUNCE for i in issues_convoy)
