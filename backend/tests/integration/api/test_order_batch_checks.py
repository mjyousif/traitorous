"""Malformed orders an API client can send (#263): a build filed on another home centre's slot,
two orders for one unit in a batch, and an army ordered to a coast."""

from domain.orders import OrderType
from engine.validator.orchestrator import validate_orders
from fastapi.testclient import TestClient
from main import app
from storage.store import GAMES
from tests.integration.api.helpers import (
    _auth_headers,
    _new_game,
    _order_payload,
    _remove_unit,
    _seated_game,
    _set_turn,
)

client = TestClient(app)


def _winter(game_id, owed_one=False):
    """Winter with Paris and Marseilles empty, so France has a build slot in each. France is owed
    two builds, or with `owed_one` only one, because England has taken Brest."""
    _remove_unit(game_id, "FRA_A_PAR")
    _remove_unit(game_id, "FRA_A_MAR")
    if owed_one:
        GAMES[game_id].ownership["BRE"] = "ENGLAND"
    _set_turn(game_id, "Winter", "Adjustments")
    client.get(f"/api/game?game_id={game_id}")
    return game_id


def _build(slot, home, unit_type="A"):
    return _order_payload(
        unit_id=slot, unit_type=unit_type, origin=home, order_type="BUILD", target=None
    )


def _batch(game_id, orders):
    return client.post(
        f"/api/orders/batch?game_id={game_id}",
        json={"power": "FRANCE", "orders": orders},
        headers=_auth_headers(),
    )


def test_a_build_on_another_home_centres_slot_is_refused():
    game_id = _winter(_seated_game())

    res = _batch(game_id, [_build("BUILD_FRANCE_PAR", "MAR")])

    assert res.status_code == 422
    assert "BUILD_FRANCE_PAR" in res.json()["detail"]
    assert GAMES[game_id].orders["BUILD_FRANCE_PAR"].order_type == OrderType.WAIVE


def test_a_single_order_on_another_home_centres_slot_is_refused():
    game_id = _winter(_seated_game())

    res = client.post(
        f"/api/order?game_id={game_id}",
        json={"order": _build("BUILD_FRANCE_MAR", "PAR")},
        headers=_auth_headers(),
    )

    assert res.status_code == 422
    assert GAMES[game_id].orders["BUILD_FRANCE_MAR"].order_type == OrderType.WAIVE


def test_a_build_slot_the_phase_does_not_have_is_refused():
    # Brest still holds a French fleet, so there is no slot to build there.
    game_id = _winter(_seated_game())

    res = _batch(game_id, [_build("BUILD_FRANCE_BRE", "BRE", unit_type="F")])

    assert res.status_code == 404
    assert "BUILD_FRANCE_BRE" not in GAMES[game_id].orders


def test_builds_on_their_own_slots_are_recorded_under_the_same_slot():
    game_id = _winter(_seated_game())

    res = _batch(game_id, [_build("BUILD_FRANCE_PAR", "PAR"), _build("BUILD_FRANCE_MAR", "MAR")])
    assert res.status_code == 200, res.text
    client.post(f"/api/adjudicate?game_id={game_id}", headers=_auth_headers())

    record = client.get(f"/api/history/0?game_id={game_id}", headers=_auth_headers()).json()
    for slot, home in (("BUILD_FRANCE_PAR", "PAR"), ("BUILD_FRANCE_MAR", "MAR")):
        assert record["orders"][slot]["origin"] == home
        assert record["resolution"]["resolutions"][slot]["succeeded"]


def test_a_power_never_builds_more_than_it_is_owed():
    game_id = _winter(_seated_game(), owed_one=True)
    assert GAMES[game_id].builds["FRANCE"]["count"] == 1

    _batch(game_id, [_build("BUILD_FRANCE_PAR", "PAR"), _build("BUILD_FRANCE_MAR", "MAR")])
    state = client.post(f"/api/adjudicate?game_id={game_id}", headers=_auth_headers()).json()

    french = [u for u in state["units"] if u["power"] == "FRANCE"]
    assert len(french) == 2


def test_two_orders_for_one_unit_in_a_batch_are_refused():
    game_id = _new_game()

    res = _batch(
        game_id,
        [_order_payload(target="BUR"), _order_payload(target="PIC")],
    )

    assert res.status_code == 422
    assert "FRA_A_PAR" in res.json()["detail"]
    assert GAMES[game_id].orders["FRA_A_PAR"].order_type == OrderType.HOLD


def test_two_builds_on_one_slot_are_refused():
    game_id = _winter(_seated_game())

    res = _batch(game_id, [_build("BUILD_FRANCE_PAR", "PAR"), _build("BUILD_FRANCE_PAR", "PAR")])

    assert res.status_code == 422


def test_an_army_ordered_to_a_coast_has_the_coast_dropped():
    game_id = _new_game()

    res = _batch(
        game_id,
        [_order_payload(unit_id="FRA_A_MAR", origin="MAR", target="SPA", target_coast="SC")],
    )

    assert res.status_code == 200, res.text
    order = GAMES[game_id].orders["FRA_A_MAR"]
    assert order.target == "SPA"
    assert order.target_coast is None


def _single_order(game_id, payload, headers=None):
    return client.post(
        f"/api/order?game_id={game_id}",
        json={"order": payload},
        headers=headers or _auth_headers(),
    )


def _winter_three_homes(game_id):
    """Winter where France has 3 open home centers (PAR, MAR, BRE) and 2 builds owed."""
    next(u for u in GAMES[game_id].units if u.id == "FRA_A_PAR").province = "BUR"
    _remove_unit(game_id, "FRA_A_MAR")
    _remove_unit(game_id, "FRA_F_BRE")
    _set_turn(game_id, "Winter", "Adjustments")
    client.get(f"/api/game?game_id={game_id}", headers=_auth_headers())
    return game_id


def _winter_disbands(game_id):
    """Winter where France keeps 3 units (PAR, MAR, BRE) but owns only PAR (count == -2)."""
    GAMES[game_id].ownership.pop("MAR", None)
    GAMES[game_id].ownership.pop("BRE", None)
    _set_turn(game_id, "Winter", "Adjustments")
    client.get(f"/api/game?game_id={game_id}", headers=_auth_headers())
    return game_id


def test_single_order_disband_cap_evicts_least_recently_chosen():
    game_id = _winter_disbands(_seated_game())
    assert GAMES[game_id].builds["FRANCE"]["count"] == -2

    # Unit list order is FRA_A_PAR, FRA_A_MAR, FRA_F_BRE; pick BRE, then PAR, then MAR.
    for uid, prov in (("FRA_F_BRE", "BRE"), ("FRA_A_PAR", "PAR"), ("FRA_A_MAR", "MAR")):
        res = _single_order(
            game_id,
            _order_payload(
                unit_id=uid,
                unit_type="F" if uid == "FRA_F_BRE" else "A",
                origin=prov,
                order_type="DISBAND",
                target=None,
            ),
        )
        assert res.status_code == 200, res.text

    orders = GAMES[game_id].orders
    assert orders["FRA_F_BRE"].order_type == OrderType.HOLD
    assert orders["FRA_F_BRE"].is_explicit is False
    assert orders["FRA_A_PAR"].order_type == OrderType.DISBAND
    assert orders["FRA_A_MAR"].order_type == OrderType.DISBAND


def test_single_order_build_cap_evicts_least_recently_chosen():
    game_id = _winter_three_homes(_seated_game())
    assert GAMES[game_id].builds["FRANCE"]["count"] == 2

    # Pick PAR, then MAR, then BRE -> PAR (oldest) is waived.
    for slot, home, utype in (
        ("BUILD_FRANCE_PAR", "PAR", "A"),
        ("BUILD_FRANCE_MAR", "MAR", "A"),
        ("BUILD_FRANCE_BRE", "BRE", "F"),
    ):
        res = _single_order(game_id, _build(slot, home, unit_type=utype))
        assert res.status_code == 200, res.text

    orders = GAMES[game_id].orders
    assert orders["BUILD_FRANCE_PAR"].order_type == OrderType.WAIVE
    assert orders["BUILD_FRANCE_PAR"].is_explicit is False
    assert orders["BUILD_FRANCE_MAR"].order_type == OrderType.BUILD
    assert orders["BUILD_FRANCE_BRE"].order_type == OrderType.BUILD

    # Now pick PAR again -> MAR (now oldest) is waived while BRE and PAR stay BUILD.
    res = _single_order(game_id, _build("BUILD_FRANCE_PAR", "PAR"))
    assert res.status_code == 200, res.text
    assert orders["BUILD_FRANCE_MAR"].order_type == OrderType.WAIVE
    assert orders["BUILD_FRANCE_MAR"].is_explicit is False
    assert orders["BUILD_FRANCE_BRE"].order_type == OrderType.BUILD
    assert orders["BUILD_FRANCE_PAR"].order_type == OrderType.BUILD


def test_batch_surplus_builds_are_capped_with_lru_and_no_validator_error():
    game_id = _winter(_seated_game(), owed_one=True)
    assert GAMES[game_id].builds["FRANCE"]["count"] == 1

    res = _batch(game_id, [_build("BUILD_FRANCE_PAR", "PAR"), _build("BUILD_FRANCE_MAR", "MAR")])
    assert res.status_code == 200, res.text

    orders = GAMES[game_id].orders
    assert orders["BUILD_FRANCE_PAR"].order_type == OrderType.WAIVE
    assert orders["BUILD_FRANCE_MAR"].order_type == OrderType.BUILD
    assert validate_orders([], orders, phase="Adjustments", builds=GAMES[game_id].builds) == []

    # A subsequent batch adding PAR again evicts MAR.
    res2 = _batch(game_id, [_build("BUILD_FRANCE_PAR", "PAR")])
    assert res2.status_code == 200, res2.text
    assert orders["BUILD_FRANCE_MAR"].order_type == OrderType.WAIVE
    assert orders["BUILD_FRANCE_PAR"].order_type == OrderType.BUILD


def test_batch_surplus_disbands_are_capped_with_lru():
    game_id = _winter_disbands(_seated_game())
    assert GAMES[game_id].builds["FRANCE"]["count"] == -2

    res = _batch(
        game_id,
        [
            _order_payload(
                unit_id="FRA_F_BRE", unit_type="F", origin="BRE", order_type="DISBAND", target=None
            ),
            _order_payload(unit_id="FRA_A_PAR", origin="PAR", order_type="DISBAND", target=None),
            _order_payload(unit_id="FRA_A_MAR", origin="MAR", order_type="DISBAND", target=None),
        ],
    )
    assert res.status_code == 200, res.text

    orders = GAMES[game_id].orders
    assert orders["FRA_F_BRE"].order_type == OrderType.HOLD
    assert orders["FRA_A_PAR"].order_type == OrderType.DISBAND
    assert orders["FRA_A_MAR"].order_type == OrderType.DISBAND

    # Adding BRE in a new batch evicts PAR (oldest of the two remaining disbands).
    res2 = _batch(
        game_id,
        [
            _order_payload(
                unit_id="FRA_F_BRE", unit_type="F", origin="BRE", order_type="DISBAND", target=None
            )
        ],
    )
    assert res2.status_code == 200, res2.text
    assert orders["FRA_A_PAR"].order_type == OrderType.HOLD
    assert orders["FRA_A_MAR"].order_type == OrderType.DISBAND
    assert orders["FRA_F_BRE"].order_type == OrderType.DISBAND


def test_winter_adjustment_orders_and_picked_seq_stay_secret_from_other_seat():
    game_id = _winter_three_homes(_seated_game())
    res = _single_order(game_id, _build("BUILD_FRANCE_PAR", "PAR"))
    assert res.status_code == 200, res.text
    assert GAMES[game_id].orders["BUILD_FRANCE_PAR"].picked_seq > 0

    bob_view = client.get(
        f"/api/game?game_id={game_id}",
        headers=_auth_headers("bob", "bob@test.com"),
    )
    assert bob_view.status_code == 200
    bob_slot = bob_view.json()["state"]["orders"]["BUILD_FRANCE_PAR"]
    assert bob_slot["order_type"] == "WAIVE"
    assert bob_slot["picked_seq"] == 0


def test_batch_with_unknown_unit_id_is_refused_and_changes_nothing():
    game_id = _new_game()
    GAMES[game_id].finalized_powers.append("FRANCE")

    res = _batch(
        game_id,
        [
            _order_payload(unit_id="FRA_A_PAR", target="BUR"),
            _order_payload(unit_id="NOPE", origin="PAR", order_type="HOLD", target=None),
        ],
    )

    assert res.status_code == 404
    assert "NOPE" in res.json()["detail"]
    assert GAMES[game_id].orders["FRA_A_PAR"].order_type == OrderType.HOLD
    assert "NOPE" not in GAMES[game_id].orders
    assert "FRANCE" in GAMES[game_id].finalized_powers
