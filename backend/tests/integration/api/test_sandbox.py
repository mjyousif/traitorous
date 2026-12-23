"""A player's private sandbox of a live match: isolation from the real match, and what carries back."""

import pytest
from domain.orders import OrderType
from fastapi.testclient import TestClient
from main import app
from storage.store import GAMES
from tests.integration.api.helpers import (
    _auth_headers,
    _germany_moves_to_silesia,
    _order_payload,
    _seated_game,
)

client = TestClient(app)


def _enter_sandbox(game_id, power="FRANCE"):
    res = client.post(f"/api/sandbox/enter?game_id={game_id}", json={"power": power})
    assert res.status_code == 200
    return res.json()


def _exit_sandbox(sandbox_id, power="FRANCE"):
    res = client.post(f"/api/sandbox/exit?game_id={sandbox_id}", json={"power": power})
    assert res.status_code == 200
    return res.json()


def test_opening_a_sandbox_leaves_an_opponents_finalized_orders_alone():
    game_id = _seated_game()
    _germany_moves_to_silesia(game_id)
    client.post(f"/api/finalize?game_id={game_id}", json={"power": "GERMANY", "force": True})

    sandbox = _enter_sandbox(game_id)
    _exit_sandbox(sandbox["game_id"])

    assert GAMES[game_id].finalized_powers == ["GERMANY"]
    assert GAMES[game_id].orders["GER_A_BER"].order_type == OrderType.MOVE
    assert GAMES[game_id].orders["GER_A_BER"].target == "SIL"


def test_sandbox_runs_on_a_private_copy_that_hides_opponents_orders():
    game_id = _seated_game()
    _germany_moves_to_silesia(game_id)
    real_game = GAMES[game_id]

    sandbox = _enter_sandbox(game_id)

    assert sandbox["game_id"] != game_id
    assert GAMES[game_id] is real_game
    assert sandbox["orders"]["GER_A_BER"]["order_type"] == "HOLD"
    assert sandbox["orders"]["GER_A_BER"]["target"] is None
    # Nor does it reveal an order through any preview of the copy.
    assert sandbox["preview"]["resolutions"]["GER_A_BER"]["order_type"] == "HOLD"


def test_hypothetical_orders_never_reach_the_real_match():
    game_id = _seated_game()
    real_france_order = GAMES[game_id].orders["FRA_A_PAR"].model_copy()
    real_germany_order = GAMES[game_id].orders["GER_A_BER"].model_copy()
    sandbox_id = _enter_sandbox(game_id)["game_id"]

    client.post(f"/api/order?game_id={sandbox_id}", json={"order": _order_payload(target="BUR")})
    _germany_moves_to_silesia(sandbox_id)
    assert GAMES[game_id].orders["FRA_A_PAR"] == real_france_order
    assert GAMES[game_id].orders["GER_A_BER"] == real_germany_order

    restored = _exit_sandbox(sandbox_id)
    assert restored["game_id"] == game_id
    assert GAMES[game_id].orders["FRA_A_PAR"] == real_france_order
    assert GAMES[game_id].orders["GER_A_BER"] == real_germany_order


def test_stepping_turns_in_a_sandbox_leaves_the_real_match_on_its_turn():
    game_id = _seated_game()
    sandbox_id = _enter_sandbox(game_id)["game_id"]

    res = client.post(f"/api/adjudicate?game_id={sandbox_id}")
    assert res.status_code == 200
    assert res.json()["season"] == "Fall"
    assert GAMES[sandbox_id].season == "Fall"
    assert GAMES[game_id].season == "Spring"


def test_hypothetical_orders_for_own_and_foreign_units_restore_real_match_on_exit():
    game_id = _seated_game()
    client.post(f"/api/order?game_id={game_id}", json={"order": _order_payload(target="MAR")})
    client.post(f"/api/finalize?game_id={game_id}", json={"power": "FRANCE", "force": True})

    sandbox_id = _enter_sandbox(game_id)["game_id"]
    client.post(f"/api/order?game_id={sandbox_id}", json={"order": _order_payload(target="BUR")})
    _germany_moves_to_silesia(sandbox_id)

    state = _exit_sandbox(sandbox_id)

    assert state["game_id"] == game_id
    assert state["orders"]["FRA_A_PAR"]["target"] == "MAR"
    assert state["orders"]["GER_A_BER"]["order_type"] == "HOLD"
    assert GAMES[game_id].orders["FRA_A_PAR"].target == "MAR"
    assert GAMES[game_id].finalized_powers == ["FRANCE"]


def test_reentering_hypothetical_mode_same_turn_resumes_branch_until_turn_ends():
    from storage.store import PRIVATE_SANDBOXES

    game_id = _seated_game()
    sbx_1 = _enter_sandbox(game_id)["game_id"]
    client.post(f"/api/order?game_id={sbx_1}", json={"order": _order_payload(target="BUR")})
    assert client.post(f"/api/adjudicate?game_id={sbx_1}").status_code == 200
    assert GAMES[sbx_1].season == "Fall"

    restored = _exit_sandbox(sbx_1)
    assert restored["season"] == "Spring"

    # Re-entering on the same live turn resumes the existing stepped hypothetical branch.
    resumed = _enter_sandbox(game_id)
    assert resumed["game_id"] == sbx_1
    assert resumed["season"] == "Fall"
    assert any(u["province"] == "BUR" for u in resumed["units"])

    # Advancing the real match erases the ephemeral branch for the ended turn.
    for power in ("FRANCE", "GERMANY"):
        client.post(f"/api/finalize?game_id={game_id}", json={"power": power, "force": True})
    assert GAMES[game_id].season == "Fall"
    assert sbx_1 not in GAMES
    assert (game_id, "FRANCE") not in PRIVATE_SANDBOXES

    fresh = _enter_sandbox(game_id)
    assert fresh["game_id"] != sbx_1
    assert fresh["season"] == "Fall"


def test_browsing_a_sandbox_without_changes_keeps_own_finalization():
    game_id = _seated_game()
    client.post(f"/api/finalize?game_id={game_id}", json={"power": "FRANCE", "force": True})

    _exit_sandbox(_enter_sandbox(game_id)["game_id"])

    assert GAMES[game_id].finalized_powers == ["FRANCE"]


def test_exiting_after_match_moved_on_returns_new_live_turn():
    game_id = _seated_game()
    sandbox_id = _enter_sandbox(game_id)["game_id"]

    for power in ("FRANCE", "GERMANY"):
        client.post(f"/api/finalize?game_id={game_id}", json={"power": power, "force": True})
    assert GAMES[game_id].season == "Fall"

    # Branch was erased when the match moved on; re-entering starts a fresh branch on Fall.
    assert (
        client.post(f"/api/sandbox/exit?game_id={sandbox_id}", json={"power": "FRANCE"}).status_code
        == 404
    )
    fresh = _enter_sandbox(game_id)
    assert fresh["season"] == "Fall"


def test_sandbox_orders_do_not_return_after_the_player_left_the_seat():
    game_id = _seated_game()
    sandbox_id = _enter_sandbox(game_id, "GERMANY")["game_id"]
    _germany_moves_to_silesia(sandbox_id)
    client.post(
        f"/api/games/{game_id}/surrender",
        json={"power": "GERMANY", "user_id": "bob"},
    )

    assert sandbox_id not in GAMES
    assert GAMES[game_id].orders["GER_A_BER"].order_type == OrderType.HOLD


def test_one_player_keeps_one_sandbox_per_match():
    game_id = _seated_game()
    first = _enter_sandbox(game_id)["game_id"]
    second = _enter_sandbox(game_id)["game_id"]

    assert first == second
    assert first in GAMES


def test_each_player_has_their_own_sandbox():
    game_id = _seated_game()
    host_sandbox = _enter_sandbox(game_id, "FRANCE")["game_id"]
    bob_sandbox = _enter_sandbox(game_id, "GERMANY")["game_id"]
    _germany_moves_to_silesia(bob_sandbox)

    assert host_sandbox != bob_sandbox
    assert GAMES[host_sandbox].orders["GER_A_BER"].order_type == OrderType.HOLD


def test_deleting_a_match_removes_its_sandboxes():
    import asyncio

    from storage.store import delete_game_everywhere

    game_id = _seated_game()
    sandbox_id = _enter_sandbox(game_id)["game_id"]

    assert asyncio.run(delete_game_everywhere(game_id)) is True

    assert sandbox_id not in GAMES
    assert (
        client.post(f"/api/sandbox/exit?game_id={sandbox_id}", json={"power": "FRANCE"}).status_code
        == 404
    )


@pytest.mark.parametrize(
    "path",
    [
        "/api/sandbox/exit",
        "/api/sandbox/clear-foreign",
    ],
)
def test_sandbox_writes_are_refused_on_a_live_match(path):
    game_id = _seated_game()
    _germany_moves_to_silesia(game_id)
    orders_before = {k: v.model_copy() for k, v in GAMES[game_id].orders.items()}

    res = client.post(f"{path}?game_id={game_id}", json={"power": "FRANCE"})

    assert res.status_code == 409
    assert GAMES[game_id].orders == orders_before
    assert GAMES[game_id].season == "Spring"


def test_saved_sandbox_keeps_its_own_board():
    save = client.post("/api/games/new-sandbox", json={"name": "Study"}, headers=_auth_headers())
    game_id = save.json()["game_id"]

    assert _enter_sandbox(game_id)["game_id"] == game_id
    assert _exit_sandbox(game_id)["game_id"] == game_id


def test_saving_and_exporting_private_sandbox_keeps_real_and_hypothetical_phases():
    game_id = _seated_game()
    # Advance the real match by 1 phase (Spring 1901 Movement -> Fall 1901 Movement)
    assert (
        client.post(f"/api/adjudicate?game_id={game_id}", headers=_auth_headers()).status_code
        == 200
    )

    # Enter Hypothetical Mode as France and resolve 2 hypothetical phases
    sandbox_id = _enter_sandbox(game_id, "FRANCE")["game_id"]
    assert client.post(f"/api/adjudicate?game_id={sandbox_id}").status_code == 200
    assert client.post(f"/api/adjudicate?game_id={sandbox_id}").status_code == 200

    expected_phases = [
        ("Spring", 1901, "Movement"),
        ("Fall", 1901, "Movement"),
        ("Spring", 1902, "Movement"),
    ]

    # Save to account from the private sandbox
    save = client.post(
        f"/api/games/save-sandbox?game_id={sandbox_id}",
        json={"name": "Hypothetical Study", "user_id": "host", "email": "host@test.com"},
    )
    assert save.status_code == 200
    saved_id = save.json()["game_id"]
    saved_history = client.get(f"/api/history?game_id={saved_id}").json()
    assert [(h["season"], h["year"], h["phase"]) for h in saved_history] == expected_phases

    # Export to solo draft sandbox from the private sandbox
    exported = client.post(f"/api/games/solo-sandbox?source_game_id={sandbox_id}")
    assert exported.status_code == 200
    exported_id = exported.json()["state"]["game_id"]
    exported_history = client.get(f"/api/history?game_id={exported_id}").json()
    assert [(h["season"], h["year"], h["phase"]) for h in exported_history] == expected_phases


def test_rewind_to_first_hypothetical_turn_restores_orders_and_truncates_future():
    game_id = _seated_game()
    sbx_id = _enter_sandbox(game_id, "FRANCE")["game_id"]

    # Plot hypothetical moves on Spring 1901 and resolve -> Fall 1901
    client.post(f"/api/order?game_id={sbx_id}", json={"order": _order_payload(target="BUR")})
    assert client.post(f"/api/adjudicate?game_id={sbx_id}").status_code == 200
    # Resolve Fall 1901 -> Winter 1901 / Spring 1902
    assert client.post(f"/api/adjudicate?game_id={sbx_id}").status_code == 200

    history_before = client.get(f"/api/history?game_id={sbx_id}").json()
    assert len(history_before) == 2

    rewound = client.post(
        f"/api/sandbox/rewind?game_id={sbx_id}",
        json={"snapshot_index": 0},
        headers=_auth_headers(),
    )
    assert rewound.status_code == 200
    body = rewound.json()
    assert body["season"] == "Spring"
    assert body["year"] == 1901
    assert body["phase"] == "Movement"
    assert body["orders"]["FRA_A_PAR"]["order_type"] == "MOVE"
    assert body["orders"]["FRA_A_PAR"]["target"] == "BUR"
    assert any(u["province"] == "PAR" for u in body["units"] if u["power"] == "FRANCE")

    history_after = client.get(f"/api/history?game_id={sbx_id}").json()
    assert history_after == []
    # Real match remains untouched on Spring 1901 with default orders
    assert GAMES[game_id].season == "Spring"
    assert GAMES[game_id].orders["FRA_A_PAR"].order_type == OrderType.HOLD


def test_rewind_to_middle_hypothetical_turn_keeps_earlier_and_drops_later():
    game_id = _seated_game()
    sbx_id = _enter_sandbox(game_id, "FRANCE")["game_id"]

    # Step Spring 1901 -> Fall 1901
    client.post(f"/api/order?game_id={sbx_id}", json={"order": _order_payload(target="BUR")})
    assert client.post(f"/api/adjudicate?game_id={sbx_id}").status_code == 200
    # Plot a Fall 1901 move (now at BUR -> MUN) and step -> Winter/Spring
    client.post(
        f"/api/order?game_id={sbx_id}",
        json={"order": _order_payload(unit_id="FRA_A_PAR", origin="BUR", target="MUN")},
    )
    assert client.post(f"/api/adjudicate?game_id={sbx_id}").status_code == 200

    history_before = client.get(f"/api/history?game_id={sbx_id}").json()
    assert len(history_before) == 2

    rewound = client.post(
        f"/api/sandbox/rewind?game_id={sbx_id}",
        json={"snapshot_index": 1},
        headers=_auth_headers(),
    )
    assert rewound.status_code == 200
    body = rewound.json()
    assert body["season"] == "Fall"
    assert body["year"] == 1901
    assert body["orders"]["FRA_A_PAR"]["target"] == "MUN"

    history_after = client.get(f"/api/history?game_id={sbx_id}").json()
    assert len(history_after) == 1
    assert history_after[0]["season"] == "Spring"


def test_rewind_rejects_invalid_snapshot_index():
    game_id = _seated_game()
    sbx_id = _enter_sandbox(game_id, "FRANCE")["game_id"]
    assert client.post(f"/api/adjudicate?game_id={sbx_id}").status_code == 200

    out_of_range = client.post(
        f"/api/sandbox/rewind?game_id={sbx_id}",
        json={"snapshot_index": 5},
        headers=_auth_headers(),
    )
    assert out_of_range.status_code == 400

    negative = client.post(
        f"/api/sandbox/rewind?game_id={sbx_id}",
        json={"snapshot_index": -1},
        headers=_auth_headers(),
    )
    assert negative.status_code == 422


def test_reset_hypothetical_branch_restores_live_turn_and_masks_foreign_orders():
    game_id = _seated_game()
    # Set France's live order and Germany's hidden live order
    client.post(f"/api/order?game_id={game_id}", json={"order": _order_payload(target="MAR")})
    _germany_moves_to_silesia(game_id)

    sbx_id = _enter_sandbox(game_id, "FRANCE")["game_id"]
    # Plot hypothetical orders for both powers and step forward
    client.post(f"/api/order?game_id={sbx_id}", json={"order": _order_payload(target="BUR")})
    _germany_moves_to_silesia(sbx_id)
    assert client.post(f"/api/adjudicate?game_id={sbx_id}").status_code == 200
    assert len(client.get(f"/api/history?game_id={sbx_id}").json()) == 1

    reset = client.post(f"/api/sandbox/reset?game_id={sbx_id}", headers=_auth_headers())
    assert reset.status_code == 200
    body = reset.json()
    assert body["game_id"] == sbx_id
    assert body["season"] == "Spring"
    assert body["year"] == 1901
    assert body["phase"] == "Movement"
    # Caller's live order is preserved
    assert body["orders"]["FRA_A_PAR"]["order_type"] == "MOVE"
    assert body["orders"]["FRA_A_PAR"]["target"] == "MAR"
    # Opponent's live order (BER -> SIL) is masked in both orders and preview
    assert body["orders"]["GER_A_BER"]["order_type"] == "HOLD"
    assert body["orders"]["GER_A_BER"]["target"] is None
    assert body["preview"]["resolutions"]["GER_A_BER"]["order_type"] == "HOLD"
    # Hypothetical history cleared, real match untouched
    assert client.get(f"/api/history?game_id={sbx_id}").json() == []
    assert GAMES[game_id].orders["GER_A_BER"].target == "SIL"


def test_other_player_cannot_rewind_or_reset_foreign_private_sandbox():
    game_id = _seated_game()
    sbx_id = _enter_sandbox(game_id, "FRANCE")["game_id"]
    assert client.post(f"/api/adjudicate?game_id={sbx_id}").status_code == 200

    bob_headers = _auth_headers(user_id="bob", email="bob@test.com")
    assert (
        client.post(
            f"/api/sandbox/rewind?game_id={sbx_id}",
            json={"snapshot_index": 0},
            headers=bob_headers,
        ).status_code
        == 403
    )
    assert (
        client.post(f"/api/sandbox/reset?game_id={sbx_id}", headers=bob_headers).status_code == 403
    )
    # France's hypothetical branch is intact
    assert len(client.get(f"/api/history?game_id={sbx_id}").json()) == 1


def test_rewind_and_reset_refused_on_live_match_and_saved_sandbox():
    game_id = _seated_game()
    _germany_moves_to_silesia(game_id)
    orders_before = {k: v.model_copy() for k, v in GAMES[game_id].orders.items()}

    assert (
        client.post(
            f"/api/sandbox/rewind?game_id={game_id}",
            json={"snapshot_index": 0},
            headers=_auth_headers(),
        ).status_code
        == 409
    )
    assert (
        client.post(f"/api/sandbox/reset?game_id={game_id}", headers=_auth_headers()).status_code
        == 409
    )
    assert GAMES[game_id].orders == orders_before

    save = client.post("/api/games/new-sandbox", json={"name": "Study"}, headers=_auth_headers())
    saved_id = save.json()["game_id"]
    assert (
        client.post(f"/api/sandbox/reset?game_id={saved_id}", headers=_auth_headers()).status_code
        == 409
    )


def test_saved_sandbox_rewind_restores_orders_truncates_history_and_blocks_non_owner():
    host_headers = _auth_headers(
        user_id="11111111-1111-4111-8111-111111111111", email="host@test.com"
    )
    bob_headers = _auth_headers(
        user_id="22222222-2222-4222-8222-222222222222", email="bob@test.com"
    )
    save = client.post("/api/games/new-sandbox", json={"name": "Study"}, headers=host_headers)
    assert save.status_code == 200
    saved_id = save.json()["game_id"]

    client.post(
        f"/api/order?game_id={saved_id}",
        json={"order": _order_payload(target="BUR")},
        headers=host_headers,
    )
    assert (
        client.post(f"/api/adjudicate?game_id={saved_id}", headers=host_headers).status_code == 200
    )
    assert (
        client.post(f"/api/adjudicate?game_id={saved_id}", headers=host_headers).status_code == 200
    )
    assert len(client.get(f"/api/history?game_id={saved_id}", headers=host_headers).json()) == 2

    assert (
        client.post(
            f"/api/sandbox/rewind?game_id={saved_id}",
            json={"snapshot_index": 0},
            headers=bob_headers,
        ).status_code
        == 403
    )

    rewound = client.post(
        f"/api/sandbox/rewind?game_id={saved_id}",
        json={"snapshot_index": 0},
        headers=host_headers,
    )
    assert rewound.status_code == 200
    body = rewound.json()
    assert body["season"] == "Spring"
    assert body["year"] == 1901
    assert body["phase"] == "Movement"
    assert body["orders"]["FRA_A_PAR"]["order_type"] == "MOVE"
    assert body["orders"]["FRA_A_PAR"]["target"] == "BUR"
    assert client.get(f"/api/history?game_id={saved_id}", headers=host_headers).json() == []
