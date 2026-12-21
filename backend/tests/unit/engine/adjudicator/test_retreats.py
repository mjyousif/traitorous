"""Retreat phase adjudication."""

from domain.board import Unit, UnitType
from domain.orders import Order, OrderType
from engine.adjudicator.resolver import adjudicate_turn


def test_adjudicator_retreat_phase_execution():
    """Dislodged units remain in new_units with is_dislodged=True and can retreat or disband in Retreats phase."""
    units = [
        Unit(id="FRA_A_PAR", power="FRANCE", unit_type=UnitType.ARMY, province="PAR"),
        Unit(id="FRA_A_MAR", power="FRANCE", unit_type=UnitType.ARMY, province="MAR"),
        Unit(id="GER_A_BUR", power="GERMANY", unit_type=UnitType.ARMY, province="BUR"),
    ]
    ownership = {"PAR": "FRANCE", "MAR": "FRANCE", "BUR": "GERMANY"}
    orders = {
        "FRA_A_PAR": Order(
            unit_id="FRA_A_PAR",
            power="FRANCE",
            unit_type=UnitType.ARMY,
            origin="PAR",
            order_type=OrderType.MOVE,
            target="BUR",
            is_explicit=True,
        ),
        "FRA_A_MAR": Order(
            unit_id="FRA_A_MAR",
            power="FRANCE",
            unit_type=UnitType.ARMY,
            origin="MAR",
            order_type=OrderType.SUPPORT,
            aux_unit_origin="PAR",
            target="BUR",
            is_explicit=True,
        ),
        "GER_A_BUR": Order(
            unit_id="GER_A_BUR",
            power="GERMANY",
            unit_type=UnitType.ARMY,
            origin="BUR",
            order_type=OrderType.HOLD,
            is_explicit=True,
        ),
    }

    res_mov = adjudicate_turn(units, orders, ownership, "Spring", 1901, "Movement")
    assert res_mov.next_phase == "Retreats"
    dislodged_units = [u for u in res_mov.new_units if u.is_dislodged]
    assert len(dislodged_units) == 1
    assert dislodged_units[0].id == "GER_A_BUR"
    assert dislodged_units[0].province == "BUR"

    # Case 1: Germany retreats GER_A_BUR to MUN
    retreat_orders = {
        "GER_A_BUR": Order(
            unit_id="GER_A_BUR",
            power="GERMANY",
            unit_type=UnitType.ARMY,
            origin="BUR",
            order_type=OrderType.RETREAT,
            target="MUN",
            is_explicit=True,
        )
    }
    res_ret = adjudicate_turn(
        res_mov.new_units,
        retreat_orders,
        res_mov.new_ownership,
        "Spring",
        1901,
        "Retreats",
        retreats=res_mov.retreats,
    )
    assert res_ret.next_season == "Fall"
    assert res_ret.next_phase == "Movement"
    assert res_ret.resolutions["GER_A_BUR"].succeeded is True
    ger_unit = next((u for u in res_ret.new_units if u.id == "GER_A_BUR"), None)
    assert ger_unit is not None
    assert ger_unit.province == "MUN"
    assert ger_unit.is_dislodged is False

    # Case 2: Germany disbands GER_A_BUR during Retreats
    disband_orders = {
        "GER_A_BUR": Order(
            unit_id="GER_A_BUR",
            power="GERMANY",
            unit_type=UnitType.ARMY,
            origin="BUR",
            order_type=OrderType.DISBAND,
            is_explicit=True,
        )
    }
    res_dis = adjudicate_turn(
        res_mov.new_units,
        disband_orders,
        res_mov.new_ownership,
        "Spring",
        1901,
        "Retreats",
        retreats=res_mov.retreats,
    )
    assert all(u.id != "GER_A_BUR" for u in res_dis.new_units)


def test_adjudicator_fleet_retreat_to_split_coast_requires_explicit_coast():
    """Coastless retreat to a split-coast province is voided; coast-qualified retreat succeeds."""
    units = [
        Unit(id="FRA_F_MAO", power="FRANCE", unit_type=UnitType.FLEET, province="MAO"),
        Unit(id="ENG_F_NAO", power="ENGLAND", unit_type=UnitType.FLEET, province="NAO"),
        Unit(id="ENG_F_IRI", power="ENGLAND", unit_type=UnitType.FLEET, province="IRI"),
    ]
    ownership = {"MAO": "FRANCE", "NAO": "ENGLAND", "IRI": "ENGLAND"}
    mov_orders = {
        "ENG_F_NAO": Order(
            unit_id="ENG_F_NAO",
            power="ENGLAND",
            unit_type=UnitType.FLEET,
            origin="NAO",
            order_type=OrderType.MOVE,
            target="MAO",
            is_explicit=True,
        ),
        "ENG_F_IRI": Order(
            unit_id="ENG_F_IRI",
            power="ENGLAND",
            unit_type=UnitType.FLEET,
            origin="IRI",
            order_type=OrderType.SUPPORT,
            aux_unit_origin="NAO",
            target="MAO",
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

    res_mov = adjudicate_turn(units, mov_orders, ownership, "Spring", 1901, "Movement")
    assert res_mov.next_phase == "Retreats"
    assert res_mov.retreats is not None
    assert "SPA/NC" in res_mov.retreats["FRANCE"]["F MAO"]
    assert "SPA/SC" in res_mov.retreats["FRANCE"]["F MAO"]

    # Coastless retreat is voided and unit disbands.
    coastless = {
        "FRA_F_MAO": Order(
            unit_id="FRA_F_MAO",
            power="FRANCE",
            unit_type=UnitType.FLEET,
            origin="MAO",
            order_type=OrderType.RETREAT,
            target="SPA",
            target_coast=None,
            is_explicit=True,
        )
    }
    res_void = adjudicate_turn(
        res_mov.new_units,
        coastless,
        res_mov.new_ownership,
        "Spring",
        1901,
        "Retreats",
        retreats=res_mov.retreats,
    )
    assert res_void.resolutions["FRA_F_MAO"].succeeded is False
    assert all(u.id != "FRA_F_MAO" for u in res_void.new_units)

    # Coast-qualified retreat lands on the chosen coast.
    with_coast = {
        "FRA_F_MAO": Order(
            unit_id="FRA_F_MAO",
            power="FRANCE",
            unit_type=UnitType.FLEET,
            origin="MAO",
            order_type=OrderType.RETREAT,
            target="SPA",
            target_coast="NC",
            is_explicit=True,
        )
    }
    res_ok = adjudicate_turn(
        res_mov.new_units,
        with_coast,
        res_mov.new_ownership,
        "Spring",
        1901,
        "Retreats",
        retreats=res_mov.retreats,
    )
    assert res_ok.resolutions["FRA_F_MAO"].succeeded is True
    fra_fleet = next((u for u in res_ok.new_units if u.id == "FRA_F_MAO"), None)
    assert fra_fleet is not None
    assert fra_fleet.province == "SPA"
    assert fra_fleet.coast == "NC"
