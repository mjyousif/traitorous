"""Retreat checks: a dislodged unit left without a retreat disbands."""

from domain.board import Unit, UnitType
from domain.issues import IssueCode, IssueSeverity
from domain.orders import Order, OrderType
from engine.validator.orchestrator import validate_orders


def test_validator_warns_that_an_unordered_retreat_disbands():
    unit = Unit(
        id="FRA_A_BUR",
        power="FRANCE",
        unit_type=UnitType.ARMY,
        province="BUR",
        is_dislodged=True,
    )
    order = Order(
        unit_id=unit.id,
        power="FRANCE",
        unit_type=UnitType.ARMY,
        origin="BUR",
        order_type=OrderType.DISBAND,
        is_explicit=False,
    )

    issues = validate_orders(
        [unit], {unit.id: order}, include_unassigned_warnings=True, phase="Retreats"
    )

    assert any("will disband" in i.message for i in issues)


def _fleet_retreat_order(
    province: str, target: str, target_coast: str | None = None
) -> tuple[Unit, Order]:
    unit = Unit(
        id=f"FRA_F_{province}",
        power="FRANCE",
        unit_type=UnitType.FLEET,
        province=province,
        is_dislodged=True,
    )
    order = Order(
        unit_id=unit.id,
        power="FRANCE",
        unit_type=UnitType.FLEET,
        origin=province,
        order_type=OrderType.RETREAT,
        target=target,
        target_coast=target_coast,
        is_explicit=True,
    )
    return unit, order


def test_coastless_fleet_retreat_with_both_coasts_open_is_error():
    unit, order = _fleet_retreat_order("MAO", "SPA", None)
    issues = validate_orders(
        [unit],
        {unit.id: order},
        phase="Retreats",
        retreats={"FRANCE": {"F MAO": ["SPA/NC", "SPA/SC"]}},
    )
    errors = [i for i in issues if i.severity == IssueSeverity.ERROR]
    assert len(errors) == 1
    assert errors[0].code == IssueCode.ILLEGAL_MOVE


def test_coastless_fleet_retreat_with_single_reachable_coast_is_error():
    unit, order = _fleet_retreat_order("GAS", "SPA", None)
    issues = validate_orders(
        [unit],
        {unit.id: order},
        phase="Retreats",
        retreats={"FRANCE": {"F GAS": ["SPA/NC"]}},
    )
    errors = [i for i in issues if i.severity == IssueSeverity.ERROR]
    assert len(errors) == 1
    assert errors[0].code == IssueCode.ILLEGAL_MOVE


def test_wrong_coast_fleet_retreat_is_error():
    unit, order = _fleet_retreat_order("GAS", "SPA", "SC")
    issues = validate_orders(
        [unit],
        {unit.id: order},
        phase="Retreats",
        retreats={"FRANCE": {"F GAS": ["SPA/NC"]}},
    )
    errors = [i for i in issues if i.severity == IssueSeverity.ERROR]
    assert len(errors) == 1
    assert errors[0].code == IssueCode.ILLEGAL_MOVE


def test_valid_coast_fleet_retreat_passes():
    unit, order = _fleet_retreat_order("GAS", "SPA", "NC")
    issues = validate_orders(
        [unit],
        {unit.id: order},
        phase="Retreats",
        retreats={"FRANCE": {"F GAS": ["SPA/NC"]}},
    )
    assert not [i for i in issues if i.severity == IssueSeverity.ERROR]


def test_coastless_fleet_retreat_without_retreats_map_is_error():
    unit, order = _fleet_retreat_order("MAO", "SPA", None)
    issues = validate_orders([unit], {unit.id: order}, phase="Retreats", retreats=None)
    errors = [i for i in issues if i.severity == IssueSeverity.ERROR]
    assert len(errors) == 1
    assert errors[0].code == IssueCode.ILLEGAL_MOVE


def test_army_retreat_to_split_coast_province_has_no_coast():
    unit = Unit(
        id="FRA_A_GAS",
        power="FRANCE",
        unit_type=UnitType.ARMY,
        province="GAS",
        is_dislodged=True,
    )
    valid_order = Order(
        unit_id=unit.id,
        power="FRANCE",
        unit_type=UnitType.ARMY,
        origin="GAS",
        order_type=OrderType.RETREAT,
        target="SPA",
        is_explicit=True,
    )
    assert not [
        i
        for i in validate_orders(
            [unit],
            {unit.id: valid_order},
            phase="Retreats",
            retreats={"FRANCE": {"A GAS": ["SPA"]}},
        )
        if i.severity == IssueSeverity.ERROR
    ]

    bad_order = valid_order.model_copy(update={"target_coast": "NC"})
    errors = [
        i
        for i in validate_orders(
            [unit],
            {unit.id: bad_order},
            phase="Retreats",
            retreats={"FRANCE": {"A GAS": ["SPA"]}},
        )
        if i.severity == IssueSeverity.ERROR
    ]
    assert len(errors) == 1
    assert errors[0].code == IssueCode.ILLEGAL_MOVE
