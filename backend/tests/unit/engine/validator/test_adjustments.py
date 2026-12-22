"""Winter checks: builds that would be lost and excess adjustment orders."""

from domain.board import Unit, UnitType
from domain.issues import IssueCode, IssueSeverity
from domain.orders import Order, OrderType
from engine.adjudicator.resolver import adjudicate_turn
from engine.validator.orchestrator import validate_orders


def _french_build_slot(home, order_type, is_explicit):
    return Order(
        unit_id=f"BUILD_FRANCE_{home}",
        power="FRANCE",
        unit_type=UnitType.ARMY,
        origin=home,
        order_type=order_type,
        is_explicit=is_explicit,
    )


def _build_warnings(orders, count=2):
    issues = validate_orders(
        [],
        {o.unit_id: o for o in orders},
        include_unassigned_warnings=True,
        phase="Adjustments",
        builds={"FRANCE": {"count": count, "homes": ["PAR", "MAR", "BRE"]}},
    )
    return [i for i in issues if i.code == IssueCode.UNASSIGNED_UNIT]


def test_validator_warns_about_builds_that_would_be_lost():
    orders = [
        _french_build_slot("PAR", OrderType.BUILD, True),
        _french_build_slot("MAR", OrderType.WAIVE, False),
        _french_build_slot("BRE", OrderType.WAIVE, False),
    ]

    warnings = _build_warnings(orders)

    assert len(warnings) == 1
    assert warnings[0].title == "1 Unused Build"
    assert warnings[0].provinces == ["MAR", "BRE"]


def test_validator_is_quiet_once_every_build_is_decided():
    all_used = [
        _french_build_slot("PAR", OrderType.BUILD, True),
        _french_build_slot("MAR", OrderType.BUILD, True),
        _french_build_slot("BRE", OrderType.WAIVE, False),
    ]
    waived_on_purpose = [
        _french_build_slot("PAR", OrderType.WAIVE, True),
        _french_build_slot("MAR", OrderType.WAIVE, True),
        _french_build_slot("BRE", OrderType.WAIVE, True),
    ]

    assert _build_warnings(all_used) == []
    assert _build_warnings(waived_on_purpose) == []


def test_validator_flags_surplus_builds_as_error_even_without_unassigned_warnings():
    orders = [
        _french_build_slot("PAR", OrderType.BUILD, True),
        _french_build_slot("MAR", OrderType.BUILD, True),
        _french_build_slot("BRE", OrderType.WAIVE, False),
    ]

    issues = validate_orders(
        [],
        {o.unit_id: o for o in orders},
        include_unassigned_warnings=False,
        phase="Adjustments",
        builds={"FRANCE": {"count": 1, "homes": ["PAR", "MAR", "BRE"]}},
    )

    excess = [i for i in issues if i.code == IssueCode.EXCESS_ADJUSTMENTS]
    assert len(excess) == 1
    assert excess[0].severity == IssueSeverity.ERROR
    assert excess[0].title == "Too Many Builds (2/1)"
    assert set(excess[0].unit_ids) == {"BUILD_FRANCE_PAR", "BUILD_FRANCE_MAR"}


def test_validator_flags_surplus_disbands_and_disbands_when_count_is_zero():
    units = [
        Unit(id="FRA_A_PAR", power="FRANCE", unit_type=UnitType.ARMY, province="PAR"),
        Unit(id="FRA_A_MAR", power="FRANCE", unit_type=UnitType.ARMY, province="MAR"),
    ]
    orders = {
        u.id: Order(
            unit_id=u.id,
            power="FRANCE",
            unit_type=UnitType.ARMY,
            origin=u.province,
            order_type=OrderType.DISBAND,
            is_explicit=True,
        )
        for u in units
    }

    over_one = validate_orders(
        units,
        orders,
        include_unassigned_warnings=False,
        phase="Adjustments",
        builds={"FRANCE": {"count": -1, "homes": []}},
    )
    assert len(over_one) == 1
    assert over_one[0].code == IssueCode.EXCESS_ADJUSTMENTS
    assert over_one[0].severity == IssueSeverity.ERROR
    assert over_one[0].title == "Too Many Disbands (2/1)"

    no_deficit = validate_orders(
        units,
        orders,
        include_unassigned_warnings=False,
        phase="Adjustments",
        builds={"FRANCE": {"count": 0, "homes": []}},
    )
    assert len(no_deficit) == 1
    assert no_deficit[0].code == IssueCode.EXCESS_ADJUSTMENTS
    assert no_deficit[0].title == "Too Many Disbands (2/0)"


def test_adjudicator_never_drops_surplus_build_or_disband_without_validator_issue():
    # Surplus builds (count == 1, 2 BUILD orders)
    units_b = [Unit(id="FRA_A_BUR", power="FRANCE", unit_type=UnitType.ARMY, province="BUR")]
    ownership_b = {"PAR": "FRANCE", "MAR": "FRANCE"}
    orders_b = {
        "FRA_A_BUR": Order(
            unit_id="FRA_A_BUR",
            power="FRANCE",
            unit_type=UnitType.ARMY,
            origin="BUR",
            order_type=OrderType.HOLD,
            is_explicit=True,
        ),
        "BUILD_FRANCE_PAR": _french_build_slot("PAR", OrderType.BUILD, True),
        "BUILD_FRANCE_MAR": _french_build_slot("MAR", OrderType.BUILD, True),
    }
    res_b = adjudicate_turn(units_b, orders_b, ownership_b, "Winter", 1901, "Adjustments")
    assert len([u for u in res_b.new_units if u.power == "FRANCE"]) == 2
    issues_b = validate_orders(
        units_b,
        orders_b,
        include_unassigned_warnings=False,
        phase="Adjustments",
        builds={"FRANCE": {"count": 1, "homes": ["PAR", "MAR"]}},
    )
    assert any(i.code == IssueCode.EXCESS_ADJUSTMENTS for i in issues_b)

    # Surplus disbands (count == -1, 2 DISBAND orders)
    units_d = [
        Unit(id="FRA_A_PAR", power="FRANCE", unit_type=UnitType.ARMY, province="PAR"),
        Unit(id="FRA_A_MAR", power="FRANCE", unit_type=UnitType.ARMY, province="MAR"),
    ]
    ownership_d = {"PAR": "FRANCE"}
    orders_d = {
        u.id: Order(
            unit_id=u.id,
            power="FRANCE",
            unit_type=UnitType.ARMY,
            origin=u.province,
            order_type=OrderType.DISBAND,
            is_explicit=True,
        )
        for u in units_d
    }
    res_d = adjudicate_turn(units_d, orders_d, ownership_d, "Winter", 1901, "Adjustments")
    assert len([u for u in res_d.new_units if u.power == "FRANCE"]) == 1
    issues_d = validate_orders(
        units_d,
        orders_d,
        include_unassigned_warnings=False,
        phase="Adjustments",
        builds={"FRANCE": {"count": -1, "homes": []}},
    )
    assert any(i.code == IssueCode.EXCESS_ADJUSTMENTS for i in issues_d)


def test_a_centre_waived_on_purpose_is_not_an_unused_build():
    # Three builds owed: one ordered, Paris waived on purpose, only Brest undecided (#985).
    orders = [
        _french_build_slot("MAR", OrderType.BUILD, True),
        _french_build_slot("PAR", OrderType.WAIVE, True),
        _french_build_slot("BRE", OrderType.WAIVE, False),
    ]

    warnings = _build_warnings(orders, count=3)

    assert [w.title for w in warnings] == ["1 Unused Build"]
    assert warnings[0].provinces == ["BRE"]


def test_an_unpicked_disband_says_the_game_will_choose():
    units = [
        Unit(id=f"FRA_A_{p}", power="FRANCE", unit_type=UnitType.ARMY, province=p)
        for p in ("PAR", "MAR")
    ]

    issues = validate_orders(
        units, {}, phase="Adjustments", builds={"FRANCE": {"count": -1, "homes": []}}
    )

    assert "the game disbands the units farthest from home" in issues[0].message
