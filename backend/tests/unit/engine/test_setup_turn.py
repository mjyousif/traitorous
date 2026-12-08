"""The Setup turn's rules (issue #293): which turn it is, and what an undecided slot builds."""

from domain.board import UnitType
from domain.game_rules import GameRules, StartingForces
from domain.game_state import GameState
from domain.orders import Order, OrderType
from engine.game_record import played_history
from engine.order_utils import default_build_slot
from engine.setup_turn import (
    can_choose_starting_forces,
    fill_unpicked_setup_slots,
    is_setup_turn,
)
from engine.topology.registry import get_topology

TOPO = get_topology()


def test_only_adjustments_before_the_maps_first_year_are_a_setup_turn():
    assert is_setup_turn("Winter", 1900, "Adjustments", TOPO)
    assert not is_setup_turn("Winter", 1901, "Adjustments", TOPO)
    assert not is_setup_turn("Spring", 1901, "Movement", TOPO)


def test_the_classic_map_can_play_a_setup_turn():
    assert can_choose_starting_forces(TOPO)


def test_an_undecided_slot_builds_the_usual_unit_and_an_explicit_waive_stays_empty():
    orders = {
        "BUILD_RUSSIA_STP": default_build_slot("RUSSIA", "STP"),
        "BUILD_RUSSIA_MOS": default_build_slot("RUSSIA", "MOS"),
        "BUILD_FRANCE_PAR": default_build_slot("FRANCE", "PAR").model_copy(
            update={"is_explicit": True}
        ),
    }
    filled = fill_unpicked_setup_slots(orders, TOPO)
    stp = filled["BUILD_RUSSIA_STP"]
    assert (stp.order_type, stp.unit_type, stp.origin_coast) == (
        OrderType.BUILD,
        UnitType.FLEET,
        "SC",
    )
    assert filled["BUILD_RUSSIA_MOS"].unit_type == UnitType.ARMY
    assert filled["BUILD_FRANCE_PAR"].order_type == OrderType.WAIVE
    # The input is left alone.
    assert orders["BUILD_RUSSIA_STP"].order_type == OrderType.WAIVE


def test_filling_one_power_leaves_the_others_undecided():
    orders = {
        "BUILD_RUSSIA_MOS": default_build_slot("RUSSIA", "MOS"),
        "BUILD_TURKEY_ANK": default_build_slot("TURKEY", "ANK"),
    }
    filled = fill_unpicked_setup_slots(orders, TOPO, power="RUSSIA")
    assert filled["BUILD_RUSSIA_MOS"].order_type == OrderType.BUILD
    assert filled["BUILD_TURKEY_ANK"].order_type == OrderType.WAIVE


def test_the_statistics_leave_the_setup_turn_out():
    def snap(season: str, year: int, phase: str) -> GameState:
        return GameState(
            game_id="mp_x",
            season=season,
            year=year,
            phase=phase,
            active_power="FRANCE",
            units=[],
            orders={},
            ownership={},
            rules=GameRules(starting_forces=StartingForces.CHOOSE),
        )

    history = [snap("Winter", 1900, "Adjustments"), snap("Spring", 1901, "Movement")]
    played = played_history(history, history[-1])
    assert [(s.season, s.year) for s in played] == [("Spring", 1901)]


def test_an_order_that_is_not_a_build_slot_is_never_touched():
    order = Order(
        unit_id="FRA_A_PAR",
        power="FRANCE",
        unit_type=UnitType.ARMY,
        origin="PAR",
        order_type=OrderType.WAIVE,
        is_explicit=False,
    )
    assert fill_unpicked_setup_slots({"FRA_A_PAR": order}, TOPO)["FRA_A_PAR"] is order
