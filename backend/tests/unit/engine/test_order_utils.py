"""Order helpers: what unordered units do, build slots, coasts, and refusing orders that name nothing."""

import pytest
from domain.board import Unit, UnitType
from domain.game_state import GameState
from domain.orders import OrderType
from engine.order_utils import (
    build_slot_power,
    confirm_orders,
    create_default_orders,
    default_build_slot,
    fleet_coast,
    reset_foreign_orders,
    turn_label,
)
from engine.topology.provinces import PROVINCES, get_initial_1901_units

PARIS = Unit(id="FRA_A_PAR", power="FRANCE", unit_type=UnitType.ARMY, province="PAR")
DISLODGED = Unit(
    id="GER_A_BUR", power="GERMANY", unit_type=UnitType.ARMY, province="BUR", is_dislodged=True
)


def test_unordered_units_hold_in_movement_and_nothing_is_confirmed():
    orders = create_default_orders(get_initial_1901_units())
    assert len(orders) == 22
    assert {o.order_type for o in orders.values()} == {OrderType.HOLD}
    assert not any(o.is_explicit for o in orders.values())


def test_in_retreats_dislodged_units_disband_and_the_rest_hold():
    orders = create_default_orders([PARIS, DISLODGED], "Retreats")
    assert orders["GER_A_BUR"].order_type == OrderType.DISBAND
    assert orders["GER_A_BUR"].is_explicit is False
    # A unit that was not dislodged has nothing to decide.
    assert orders["FRA_A_PAR"].order_type == OrderType.HOLD
    assert orders["FRA_A_PAR"].is_explicit is True


def test_in_adjustments_every_open_home_gets_a_waived_build_slot():
    builds = {
        "FRANCE": {"count": 2, "homes": ["BRE", "MAR"]},
        "GERMANY": {"count": -1, "homes": []},
    }
    orders = create_default_orders(
        [PARIS, DISLODGED.model_copy(update={"is_dislodged": False})], "Adjustments", builds
    )

    assert orders["BUILD_FRANCE_BRE"].order_type == OrderType.WAIVE
    assert orders["BUILD_FRANCE_MAR"].order_type == OrderType.WAIVE
    assert not orders["BUILD_FRANCE_BRE"].is_explicit
    assert not any(k.startswith("BUILD_GERMANY") for k in orders)
    # A power that must disband has a decision to make, so its units are not confirmed.
    assert orders["FRA_A_PAR"].is_explicit is True
    assert orders["GER_A_BUR"].is_explicit is False


def test_a_default_build_slot_builds_nothing():
    slot = default_build_slot("ITALY", "NAP")
    assert slot.unit_id == "BUILD_ITALY_NAP"
    assert slot.order_type == OrderType.WAIVE
    assert slot.power == "ITALY"
    assert slot.origin == "NAP"


@pytest.mark.parametrize(
    "slot_id, power",
    [
        ("BUILD_FRANCE_PAR", "FRANCE"),
        ("BUILD_RUSSIA_STP", "RUSSIA"),
        ("BUILD_ATLANTIS_PAR", "ATLANTIS"),
        ("BUILD_HOLY_ROMAN_ROM", "HOLY_ROMAN"),
        ("BUILD_atlantis_PAR", "ATLANTIS"),
        ("BUILD_bad-power!_PAR", None),
        ("FRA_A_PAR", None),
        ("BUILD_FRANCE", None),
        ("", None),
    ],
)
def test_a_build_slot_names_its_power(slot_id, power):
    assert build_slot_power(slot_id) == power


@pytest.mark.parametrize(
    "unit_type, province, requested, coast",
    [
        (UnitType.ARMY, "STP", "NC", None),
        (UnitType.FLEET, "BRE", "NC", None),
        (UnitType.FLEET, "STP", "SC", "SC"),
        (UnitType.FLEET, "SPA", "NC", "NC"),
        # An unknown or missing coast falls back to the province's first coast.
        (UnitType.FLEET, "STP", "EC", PROVINCES["STP"].coasts[0]),
        (UnitType.FLEET, "BUL", None, PROVINCES["BUL"].coasts[0]),
    ],
)
def test_only_a_fleet_on_a_split_coast_has_a_coast(unit_type, province, requested, coast):
    assert fleet_coast(unit_type, PROVINCES[province], requested) == coast


def board(season="Spring", year=1901, phase="Movement") -> GameState:
    units = get_initial_1901_units()
    return GameState(
        game_id="t",
        season=season,
        year=year,
        phase=phase,
        units=units,
        orders=create_default_orders(units),
        ownership={},
    )


def test_resetting_foreign_orders_keeps_only_the_players_own():
    g = board()
    for uid, o in g.orders.items():
        g.orders[uid] = o.model_copy(
            update={"order_type": OrderType.MOVE, "target": "BUR", "is_explicit": True}
        )

    reset_foreign_orders(g, "FRANCE")

    for o in g.orders.values():
        if o.power == "FRANCE":
            assert o.order_type == OrderType.MOVE
        else:
            assert o.order_type == OrderType.HOLD
            assert not o.is_explicit


def test_turn_label_formats_season_year_and_phase():
    assert turn_label(board("Fall", 1903, "Retreats")) == "Fall 1903 Retreats"


@pytest.mark.parametrize(
    ("disbanded", "kept_is_a_choice"),
    [([], False), (["PAR"], False), (["PAR", "MAR"], True)],
)
def test_finalizing_with_disbands_unpicked_does_not_mark_units_kept(disbanded, kept_is_a_choice):
    # Two disbands owed: until both are picked, the game may still take any of the rest (#983).
    units = [
        Unit(id=f"FRA_A_{p}", power="FRANCE", unit_type=UnitType.ARMY, province=p)
        for p in ("PAR", "MAR", "BUR")
    ]
    builds = {"FRANCE": {"count": -2, "homes": []}}
    orders = create_default_orders(units, "Adjustments", builds)
    for province in disbanded:
        orders[f"FRA_A_{province}"].order_type = OrderType.DISBAND
    game = GameState(
        game_id="g",
        season="Winter",
        year=1901,
        phase="Adjustments",
        units=units,
        orders=orders,
        ownership={},
        builds=builds,
    )

    confirm_orders(game, "FRANCE")

    assert game.orders["FRA_A_BUR"].is_explicit is kept_is_a_choice
    assert all(game.orders[f"FRA_A_{p}"].is_explicit for p in disbanded)
