"""Request guards: refusing orders that name nothing, stale turns and surrendered powers."""

import pytest
from domain.board import UnitType
from domain.game_state import GameState
from domain.orders import Order, OrderType
from engine.order_utils import create_default_orders, default_build_slot
from engine.topology.provinces import get_initial_1901_units
from fastapi import HTTPException
from services.order_guards import (
    reject_if_surrendered,
    reject_stale_turn,
    validate_build_slot,
    validate_order_references,
)


def order(**fields) -> Order:
    base = {
        "unit_id": "FRA_A_PAR",
        "power": "FRANCE",
        "unit_type": UnitType.ARMY,
        "origin": "PAR",
    }
    return Order(**{**base, **fields})


@pytest.mark.parametrize(
    "bad",
    [
        order(order_type=OrderType.MOVE, target="ATL"),
        order(order_type=OrderType.SUPPORT, aux_unit_origin="NOWHERE", target="BUR"),
        order(order_type=OrderType.MOVE, target="BUR", target_coast="NC"),
        order(order_type=OrderType.MOVE, target="SPA", target_coast="EC"),
        order(unit_id="BUILD_FRANCE_XXX", order_type=OrderType.BUILD, origin="XXX"),
    ],
)
def test_orders_naming_places_that_do_not_exist_are_refused(bad):
    with pytest.raises(HTTPException) as refused:
        validate_order_references(bad)
    assert refused.value.status_code == 400


@pytest.mark.parametrize(
    "good",
    [
        order(),
        order(order_type=OrderType.MOVE, target="BUR"),
        order(order_type=OrderType.MOVE, target="SPA", target_coast="NC"),
        # Builds carry their coast on the unit being built, so it is not checked as a target.
        order(
            unit_id="BUILD_RUSSIA_STP",
            power="RUSSIA",
            unit_type=UnitType.FLEET,
            origin="STP",
            order_type=OrderType.BUILD,
            target_coast="SC",
        ),
    ],
)
def test_real_places_pass(good):
    validate_order_references(good)


def test_a_unit_orders_origin_is_not_checked_but_a_build_slots_is():
    # The order routes put the unit's own province in `origin`, so only a build slot's counts.
    validate_order_references(order(origin="XXX"))
    with pytest.raises(HTTPException):
        validate_order_references(order(unit_id="BUILD_FRANCE_XXX", origin="XXX"))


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


def test_a_request_for_the_current_turn_or_no_turn_goes_through():
    reject_stale_turn(board(), "Spring 1901 Movement")
    reject_stale_turn(board(), None)


def test_a_request_for_a_turn_that_resolved_is_refused():
    with pytest.raises(HTTPException) as refused:
        reject_stale_turn(board("Fall"), "Spring 1901 Movement")
    assert refused.value.status_code == 409
    assert "Fall 1901 Movement" in refused.value.detail


def test_reject_if_surrendered_enforces_only_in_multiplayer(monkeypatch):
    from domain.game_state import MultiplayerGameSummary
    from storage.store import GAME_SUMMARIES

    gid = "mp_surrender_unit"
    g = board()
    g.game_id = gid
    g.surrendered_powers = ["FRANCE"]
    monkeypatch.setitem(
        GAME_SUMMARIES,
        gid,
        MultiplayerGameSummary(
            game_id=gid, name="Surrender Unit", created_at="2026-11-13T00:00:00Z", is_sandbox=False
        ),
    )
    with pytest.raises(HTTPException) as exc:
        reject_if_surrendered(g, "FRANCE")
    assert exc.value.status_code == 403
    reject_if_surrendered(g, "GERMANY")

    # Sandboxes allow orders even if a power is marked surrendered.
    GAME_SUMMARIES[gid].is_sandbox = True
    reject_if_surrendered(g, "FRANCE")


def winter_with_slot(power: str, home: str) -> GameState:
    game = board(season="Winter", phase="Adjustments")
    game.units = []
    game.orders = {f"BUILD_{power}_{home}": default_build_slot(power, home)}
    return game


def fleet_build(power: str, home: str, **coast) -> Order:
    return Order(
        unit_id=f"BUILD_{power}_{home}",
        power=power,
        unit_type=UnitType.FLEET,
        origin=home,
        order_type=OrderType.BUILD,
        **coast,
    )


@pytest.mark.parametrize(
    ("power", "home", "coasts"),
    [("RUSSIA", "STP", "NC, SC"), ("FRANCE", "SPA", "NC, SC"), ("TURKEY", "BUL", "EC, SC")],
)
def test_a_fleet_build_on_a_split_coast_centre_must_name_its_coast(power, home, coasts):
    # The server never picks a coast the player did not choose (#776).
    with pytest.raises(HTTPException) as exc:
        validate_build_slot(winter_with_slot(power, home), fleet_build(power, home))
    assert exc.value.status_code == 422
    assert coasts in exc.value.detail


def test_a_fleet_build_naming_its_coast_or_on_a_single_coast_centre_passes():
    validate_build_slot(
        winter_with_slot("RUSSIA", "STP"), fleet_build("RUSSIA", "STP", origin_coast="SC")
    )
    validate_build_slot(winter_with_slot("FRANCE", "BRE"), fleet_build("FRANCE", "BRE"))
