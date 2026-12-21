"""Movement checks one unit at a time: illegal moves and supports, unconfirmed orders."""

from domain.board import Unit, UnitType
from domain.issues import IssueCode, IssueSeverity
from domain.orders import Order, OrderType
from engine.topology.provinces import get_initial_1901_units
from engine.validator.orchestrator import validate_orders


def test_validator_illegal_moves_and_support_boundaries():
    """Detect illegal moves and out-of-reach supports."""
    units = [
        Unit(id="FRA_A_PAR", power="FRANCE", unit_type=UnitType.ARMY, province="PAR"),
        Unit(id="FRA_F_BRE", power="FRANCE", unit_type=UnitType.FLEET, province="BRE"),
    ]

    orders = {
        # Army cannot move into the English Channel (sea)
        "FRA_A_PAR": Order(
            unit_id="FRA_A_PAR",
            power="FRANCE",
            unit_type=UnitType.ARMY,
            origin="PAR",
            order_type=OrderType.MOVE,
            target="ENG",
            is_explicit=True,
        ),
        # Fleet in Brest cannot move inland to Paris
        "FRA_F_BRE": Order(
            unit_id="FRA_F_BRE",
            power="FRANCE",
            unit_type=UnitType.FLEET,
            origin="BRE",
            order_type=OrderType.MOVE,
            target="PAR",
            is_explicit=True,
        ),
    }
    issues = validate_orders(units, orders)
    error_codes = [i.code for i in issues if i.severity == IssueSeverity.ERROR]
    assert error_codes.count(IssueCode.ILLEGAL_MOVE) == 2

    # Support out of reach: Army in Paris cannot support into Rome
    orders_support = {
        "FRA_A_PAR": Order(
            unit_id="FRA_A_PAR",
            power="FRANCE",
            unit_type=UnitType.ARMY,
            origin="PAR",
            order_type=OrderType.SUPPORT,
            aux_unit_origin="BRE",
            target="ROM",
            is_explicit=True,
        ),
        "FRA_F_BRE": Order(
            unit_id="FRA_F_BRE",
            power="FRANCE",
            unit_type=UnitType.FLEET,
            origin="BRE",
            order_type=OrderType.HOLD,
            is_explicit=True,
        ),
    }
    issues_sup = validate_orders(units, orders_support)
    assert any(i.code == IssueCode.ILLEGAL_SUPPORT for i in issues_sup)

    # Unit cannot support itself
    orders_self_sup = {
        "FRA_A_PAR": Order(
            unit_id="FRA_A_PAR",
            power="FRANCE",
            unit_type=UnitType.ARMY,
            origin="PAR",
            order_type=OrderType.SUPPORT,
            aux_unit_origin="PAR",
            target="PAR",
            is_explicit=True,
        ),
    }
    issues_self = validate_orders(units[:1], orders_self_sup)
    assert any(i.code == IssueCode.VOID_SUPPORT_SELF for i in issues_self)


def test_validator_unassigned_unit_warnings():
    """Unassigned units generate warnings only when requested."""
    units = get_initial_1901_units()[:2]
    orders = {
        u.id: Order(
            unit_id=u.id,
            power=u.power,
            unit_type=u.unit_type,
            origin=u.province,
            order_type=OrderType.HOLD,
            is_explicit=False,
        )
        for u in units
    }

    no_warn = validate_orders(units, orders, include_unassigned_warnings=False)
    assert not any(i.code == IssueCode.UNASSIGNED_UNIT for i in no_warn)


def test_foreign_support_does_not_leak_orders():
    """Supporting a foreign unit must emit INFO and never leak the foreign unit's actual order."""
    units = [
        Unit(id="ITA_F_WES", power="ITALY", unit_type=UnitType.FLEET, province="WES"),
        Unit(id="FRA_F_POR", power="FRANCE", unit_type=UnitType.FLEET, province="POR"),
    ]
    # France secretly orders Portugal to move to Spain
    orders = {
        "ITA_F_WES": Order(
            unit_id="ITA_F_WES",
            power="ITALY",
            unit_type=UnitType.FLEET,
            origin="WES",
            order_type=OrderType.SUPPORT,
            aux_unit_origin="POR",
            target="MAO",
            is_explicit=True,
        ),
        "FRA_F_POR": Order(
            unit_id="FRA_F_POR",
            power="FRANCE",
            unit_type=UnitType.FLEET,
            origin="POR",
            order_type=OrderType.MOVE,
            target="SPA",
            target_coast="SC",
            is_explicit=True,
        ),
    }
    issues = validate_orders(units, orders)
    ita_issues = [i for i in issues if i.power == "ITALY"]
    assert len(ita_issues) == 1
    issue = ita_issues[0]
    assert issue.severity == IssueSeverity.INFO
    assert issue.code == IssueCode.UNMATCHED_SUPPORT
    assert issue.unit_ids == ["ITA_F_WES"]
    assert "Foreign Support" in issue.title
    # Must NOT reveal France's true move to Spain or that it's holding
    assert "Spain" not in issue.message
    assert "SPA" not in issue.message
    assert "currently" not in issue.message


def test_foreign_convoy_does_not_leak_orders():
    """Convoying a foreign army must emit INFO and never leak the foreign unit's actual order."""
    units = [
        Unit(id="ENG_F_NTH", power="ENGLAND", unit_type=UnitType.FLEET, province="NTH"),
        Unit(id="FRA_A_BEL", power="FRANCE", unit_type=UnitType.ARMY, province="BEL"),
    ]
    # France secretly orders Belgium to Burgundy
    orders = {
        "ENG_F_NTH": Order(
            unit_id="ENG_F_NTH",
            power="ENGLAND",
            unit_type=UnitType.FLEET,
            origin="NTH",
            order_type=OrderType.CONVOY,
            aux_unit_origin="BEL",
            target="LON",
            is_explicit=True,
        ),
        "FRA_A_BEL": Order(
            unit_id="FRA_A_BEL",
            power="FRANCE",
            unit_type=UnitType.ARMY,
            origin="BEL",
            order_type=OrderType.MOVE,
            target="BUR",
            is_explicit=True,
        ),
    }
    issues = validate_orders(units, orders)
    eng_issues = [i for i in issues if i.power == "ENGLAND"]
    assert len(eng_issues) == 1
    issue = eng_issues[0]
    assert issue.severity == IssueSeverity.INFO
    assert issue.code == IssueCode.BROKEN_CONVOY
    assert issue.unit_ids == ["ENG_F_NTH"]
    assert "Foreign Convoy" in issue.title
    assert "Burgundy" not in issue.message
    assert "BUR" not in issue.message
    assert "not ordered to move" not in issue.message


def test_army_convoy_across_water_with_foreign_fleet_emits_info_not_warning():
    """An army moving across water with a foreign fleet present emits INFO rather than leaking."""
    units = [
        Unit(id="ENG_A_LON", power="ENGLAND", unit_type=UnitType.ARMY, province="LON"),
        Unit(id="FRA_F_ENG", power="FRANCE", unit_type=UnitType.FLEET, province="ENG"),
    ]
    # France orders fleet to HOLD
    orders = {
        "ENG_A_LON": Order(
            unit_id="ENG_A_LON",
            power="ENGLAND",
            unit_type=UnitType.ARMY,
            origin="LON",
            order_type=OrderType.MOVE,
            target="BEL",
            is_explicit=True,
        ),
        "FRA_F_ENG": Order(
            unit_id="FRA_F_ENG",
            power="FRANCE",
            unit_type=UnitType.FLEET,
            origin="ENG",
            order_type=OrderType.HOLD,
            is_explicit=True,
        ),
    }
    issues = validate_orders(units, orders)
    eng_issues = [i for i in issues if i.power == "ENGLAND"]
    assert len(eng_issues) == 1
    assert eng_issues[0].severity == IssueSeverity.INFO
    assert "Foreign Convoy Required" in eng_issues[0].title


def test_convoy_to_water_tile_emits_illegal_convoy_error():
    """A fleet cannot convoy an army onto a sea zone (#142)."""
    units = [
        Unit(id="ENG_F_ENG", power="ENGLAND", unit_type=UnitType.FLEET, province="ENG"),
        Unit(id="ENG_A_LON", power="ENGLAND", unit_type=UnitType.ARMY, province="LON"),
    ]
    orders = {
        "ENG_F_ENG": Order(
            unit_id="ENG_F_ENG",
            power="ENGLAND",
            unit_type=UnitType.FLEET,
            origin="ENG",
            order_type=OrderType.CONVOY,
            aux_unit_origin="LON",
            target="NTH",
            is_explicit=True,
        ),
        "ENG_A_LON": Order(
            unit_id="ENG_A_LON",
            power="ENGLAND",
            unit_type=UnitType.ARMY,
            origin="LON",
            order_type=OrderType.HOLD,
            is_explicit=True,
        ),
    }
    issues = validate_orders(units, orders)
    errors = [i for i in issues if i.severity == IssueSeverity.ERROR]
    assert len(errors) == 1
    assert errors[0].code == IssueCode.ILLEGAL_CONVOY
    assert "NTH" in errors[0].provinces


def test_convoy_to_inland_province_emits_illegal_convoy_error():
    """A fleet cannot convoy an army to an inland landlocked province."""
    units = [
        Unit(id="ENG_F_ENG", power="ENGLAND", unit_type=UnitType.FLEET, province="ENG"),
        Unit(id="ENG_A_LON", power="ENGLAND", unit_type=UnitType.ARMY, province="LON"),
    ]
    orders = {
        "ENG_F_ENG": Order(
            unit_id="ENG_F_ENG",
            power="ENGLAND",
            unit_type=UnitType.FLEET,
            origin="ENG",
            order_type=OrderType.CONVOY,
            aux_unit_origin="LON",
            target="PAR",
            is_explicit=True,
        ),
        "ENG_A_LON": Order(
            unit_id="ENG_A_LON",
            power="ENGLAND",
            unit_type=UnitType.ARMY,
            origin="LON",
            order_type=OrderType.HOLD,
            is_explicit=True,
        ),
    }
    issues = validate_orders(units, orders)
    errors = [i for i in issues if i.severity == IssueSeverity.ERROR]
    assert len(errors) == 1
    assert errors[0].code == IssueCode.ILLEGAL_CONVOY
    assert "PAR" in errors[0].provinces


def test_convoy_from_inland_origin_emits_illegal_convoy_error():
    """A fleet cannot convoy an army starting from an inland landlocked province."""
    units = [
        Unit(id="FRA_F_MAO", power="FRANCE", unit_type=UnitType.FLEET, province="MAO"),
        Unit(id="FRA_A_PAR", power="FRANCE", unit_type=UnitType.ARMY, province="PAR"),
    ]
    orders = {
        "FRA_F_MAO": Order(
            unit_id="FRA_F_MAO",
            power="FRANCE",
            unit_type=UnitType.FLEET,
            origin="MAO",
            order_type=OrderType.CONVOY,
            aux_unit_origin="PAR",
            target="BRE",
            is_explicit=True,
        ),
        "FRA_A_PAR": Order(
            unit_id="FRA_A_PAR",
            power="FRANCE",
            unit_type=UnitType.ARMY,
            origin="PAR",
            order_type=OrderType.HOLD,
            is_explicit=True,
        ),
    }
    issues = validate_orders(units, orders)
    errors = [i for i in issues if i.severity == IssueSeverity.ERROR]
    assert len(errors) == 1
    assert errors[0].code == IssueCode.ILLEGAL_CONVOY
    assert "PAR" in errors[0].provinces


def test_convoy_to_same_origin_emits_illegal_convoy_error():
    """A fleet cannot convoy an army back to its own origin province."""
    units = [
        Unit(id="ENG_F_ENG", power="ENGLAND", unit_type=UnitType.FLEET, province="ENG"),
        Unit(id="ENG_A_LON", power="ENGLAND", unit_type=UnitType.ARMY, province="LON"),
    ]
    orders = {
        "ENG_F_ENG": Order(
            unit_id="ENG_F_ENG",
            power="ENGLAND",
            unit_type=UnitType.FLEET,
            origin="ENG",
            order_type=OrderType.CONVOY,
            aux_unit_origin="LON",
            target="LON",
            is_explicit=True,
        ),
        "ENG_A_LON": Order(
            unit_id="ENG_A_LON",
            power="ENGLAND",
            unit_type=UnitType.ARMY,
            origin="LON",
            order_type=OrderType.HOLD,
            is_explicit=True,
        ),
    }
    issues = validate_orders(units, orders)
    errors = [i for i in issues if i.severity == IssueSeverity.ERROR]
    assert len(errors) == 1
    assert errors[0].code == IssueCode.ILLEGAL_CONVOY
    assert "LON" in errors[0].provinces


def test_fleet_convoy_disconnected_or_incomplete_chain_emits_broken_convoy():
    """A fleet ordered to convoy without a connected sea path or missing a friendly relay warns."""
    # 1. Disconnected sea path: F NTH C A LON -> NAP with no fleets in ENG/MAO/WES/TYS
    units_disc = [
        Unit(id="ENG_F_NTH", power="ENGLAND", unit_type=UnitType.FLEET, province="NTH"),
        Unit(id="ENG_A_LON", power="ENGLAND", unit_type=UnitType.ARMY, province="LON"),
    ]
    orders_disc = {
        "ENG_F_NTH": Order(
            unit_id="ENG_F_NTH",
            power="ENGLAND",
            unit_type=UnitType.FLEET,
            origin="NTH",
            order_type=OrderType.CONVOY,
            aux_unit_origin="LON",
            target="NAP",
            is_explicit=True,
        ),
        "ENG_A_LON": Order(
            unit_id="ENG_A_LON",
            power="ENGLAND",
            unit_type=UnitType.ARMY,
            origin="LON",
            order_type=OrderType.MOVE,
            target="NAP",
            via_convoy=True,
            is_explicit=True,
        ),
    }
    issues_disc = validate_orders(units_disc, orders_disc)
    fleet_warns = [
        i for i in issues_disc if "ENG_F_NTH" in i.unit_ids and i.severity == IssueSeverity.WARNING
    ]
    assert len(fleet_warns) == 1
    assert fleet_warns[0].code == IssueCode.BROKEN_CONVOY
    assert "Disconnected Convoy Chain" in fleet_warns[0].title

    # 2. Friendly 2-fleet chain where second friendly fleet (F MAO) is still holding -> WARNING
    units_inc = [
        Unit(id="FRA_A_PIC", power="FRANCE", unit_type=UnitType.ARMY, province="PIC"),
        Unit(id="FRA_F_ENG", power="FRANCE", unit_type=UnitType.FLEET, province="ENG"),
        Unit(id="FRA_F_MAO", power="FRANCE", unit_type=UnitType.FLEET, province="MAO"),
    ]
    orders_inc = {
        "FRA_A_PIC": Order(
            unit_id="FRA_A_PIC",
            power="FRANCE",
            unit_type=UnitType.ARMY,
            origin="PIC",
            order_type=OrderType.MOVE,
            target="SPA",
            via_convoy=True,
            is_explicit=True,
        ),
        "FRA_F_ENG": Order(
            unit_id="FRA_F_ENG",
            power="FRANCE",
            unit_type=UnitType.FLEET,
            origin="ENG",
            order_type=OrderType.CONVOY,
            aux_unit_origin="PIC",
            target="SPA",
            is_explicit=True,
        ),
        "FRA_F_MAO": Order(
            unit_id="FRA_F_MAO",
            power="FRANCE",
            unit_type=UnitType.FLEET,
            origin="MAO",
            order_type=OrderType.HOLD,
            is_explicit=True,
        ),
    }
    issues_inc = validate_orders(units_inc, orders_inc)
    eng_warns = [
        i for i in issues_inc if "FRA_F_ENG" in i.unit_ids and i.severity == IssueSeverity.WARNING
    ]
    assert len(eng_warns) == 1
    assert "Incomplete Convoy Chain" in eng_warns[0].title


def test_non_minimal_convoy_emits_illegal_convoy_error():
    """Redundant/non-minimal convoy links rejected by diplomacy emit ILLEGAL_CONVOY ERROR."""
    # 1. A LON, F NTH, F ENG with F NTH C A LON - BRE (F ENG bridges directly)
    units_lon = [
        Unit(id="ENG_A_LON", power="ENGLAND", unit_type=UnitType.ARMY, province="LON"),
        Unit(id="ENG_F_NTH", power="ENGLAND", unit_type=UnitType.FLEET, province="NTH"),
        Unit(id="ENG_F_ENG", power="ENGLAND", unit_type=UnitType.FLEET, province="ENG"),
    ]
    orders_lon = {
        "ENG_A_LON": Order(
            unit_id="ENG_A_LON",
            power="ENGLAND",
            unit_type=UnitType.ARMY,
            origin="LON",
            order_type=OrderType.MOVE,
            target="BRE",
            via_convoy=True,
            is_explicit=True,
        ),
        "ENG_F_NTH": Order(
            unit_id="ENG_F_NTH",
            power="ENGLAND",
            unit_type=UnitType.FLEET,
            origin="NTH",
            order_type=OrderType.CONVOY,
            aux_unit_origin="LON",
            target="BRE",
            is_explicit=True,
        ),
        "ENG_F_ENG": Order(
            unit_id="ENG_F_ENG",
            power="ENGLAND",
            unit_type=UnitType.FLEET,
            origin="ENG",
            order_type=OrderType.CONVOY,
            aux_unit_origin="LON",
            target="BRE",
            is_explicit=True,
        ),
    }
    issues_lon = validate_orders(units_lon, orders_lon)
    nth_errors = [
        i for i in issues_lon if "ENG_F_NTH" in i.unit_ids and i.severity == IssueSeverity.ERROR
    ]
    assert len(nth_errors) == 1
    assert nth_errors[0].code == IssueCode.ILLEGAL_CONVOY
    assert not [i for i in issues_lon if "ENG_F_ENG" in i.unit_ids]
    assert not [i for i in issues_lon if "ENG_A_LON" in i.unit_ids]

    # 2. Theoretically non-minimal link (F ENG C A LON - HOL even without F NTH on board)
    units_hol = [
        Unit(id="ENG_A_LON", power="ENGLAND", unit_type=UnitType.ARMY, province="LON"),
        Unit(id="ENG_F_ENG", power="ENGLAND", unit_type=UnitType.FLEET, province="ENG"),
    ]
    orders_hol = {
        "ENG_F_ENG": Order(
            unit_id="ENG_F_ENG",
            power="ENGLAND",
            unit_type=UnitType.FLEET,
            origin="ENG",
            order_type=OrderType.CONVOY,
            aux_unit_origin="LON",
            target="HOL",
            is_explicit=True,
        ),
    }
    issues_hol = validate_orders(units_hol, orders_hol)
    eng_errors = [
        i for i in issues_hol if "ENG_F_ENG" in i.unit_ids and i.severity == IssueSeverity.ERROR
    ]
    assert len(eng_errors) == 1
    assert eng_errors[0].code == IssueCode.ILLEGAL_CONVOY

    # 3. Valid 2-fleet minimal chain (A YOR -> BRE via F NTH + F ENG) has 0 errors and 0 warnings
    units_yor = [
        Unit(id="ENG_A_YOR", power="ENGLAND", unit_type=UnitType.ARMY, province="YOR"),
        Unit(id="ENG_F_NTH", power="ENGLAND", unit_type=UnitType.FLEET, province="NTH"),
        Unit(id="ENG_F_ENG", power="ENGLAND", unit_type=UnitType.FLEET, province="ENG"),
    ]
    orders_yor = {
        "ENG_A_YOR": Order(
            unit_id="ENG_A_YOR",
            power="ENGLAND",
            unit_type=UnitType.ARMY,
            origin="YOR",
            order_type=OrderType.MOVE,
            target="BRE",
            via_convoy=True,
            is_explicit=True,
        ),
        "ENG_F_NTH": Order(
            unit_id="ENG_F_NTH",
            power="ENGLAND",
            unit_type=UnitType.FLEET,
            origin="NTH",
            order_type=OrderType.CONVOY,
            aux_unit_origin="YOR",
            target="BRE",
            is_explicit=True,
        ),
        "ENG_F_ENG": Order(
            unit_id="ENG_F_ENG",
            power="ENGLAND",
            unit_type=UnitType.FLEET,
            origin="ENG",
            order_type=OrderType.CONVOY,
            aux_unit_origin="YOR",
            target="BRE",
            is_explicit=True,
        ),
    }
    issues_yor = validate_orders(units_yor, orders_yor)
    assert issues_yor == []
