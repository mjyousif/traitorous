"""Regression tests for issue #867: admin set-turn phase reset and Admin snapshot rollback/rewind."""

from domain.game_state import DrawProposal
from domain.orders import Order, OrderType, UnitType
from fastapi.testclient import TestClient
from main import app
from storage.store import GAME_HISTORY, GAMES
from tests.integration.api.helpers import _auth_headers, _seated_game, make_auth_headers

client = TestClient(app)


def _three_player_match() -> tuple[str, dict[str, str], dict[str, str], dict[str, str]]:
    """Create a 3-player match: host (FRANCE), bob (GERMANY), carol (ENGLAND)."""
    game_id = _seated_game()
    carol_headers = make_auth_headers("carol", "carol@test.com")
    joined = client.post(
        f"/api/games/{game_id}/join",
        json={"power": "ENGLAND", "user_id": "carol", "email": "carol@test.com"},
        headers=carol_headers,
    )
    assert joined.status_code == 200
    return game_id, _auth_headers(), make_auth_headers("bob", "bob@test.com"), carol_headers


def test_set_turn_clears_finalized_powers_draw_proposal_and_stale_orders():
    """Jumping phases via set-turn must clear finalizations, draws, and stale phase orders."""
    game_id, host_headers, bob_headers, _carol_headers = _three_player_match()

    # Non-creator cannot call set-turn
    forbidden = client.post(
        f"/api/admin/set-turn?game_id={game_id}",
        json={"season": "Winter", "year": 1901, "phase": "Adjustments"},
        headers=bob_headers,
    )
    assert forbidden.status_code == 403

    # France submits a MOVE order and France + Germany finalize (England does not).
    assert (
        client.post(
            f"/api/order?game_id={game_id}",
            json={
                "order": {
                    "unit_id": "FRA_A_PAR",
                    "power": "FRANCE",
                    "unit_type": "A",
                    "origin": "PAR",
                    "order_type": "MOVE",
                    "target": "BUR",
                    "is_explicit": True,
                }
            },
            headers=host_headers,
        ).status_code
        == 200
    )
    assert (
        client.post(
            f"/api/finalize?game_id={game_id}",
            json={"power": "FRANCE", "force": True},
            headers=host_headers,
        ).status_code
        == 200
    )
    assert (
        client.post(
            f"/api/finalize?game_id={game_id}",
            json={"power": "GERMANY", "force": True},
            headers=bob_headers,
        ).status_code
        == 200
    )
    GAMES[game_id].draw_proposal = DrawProposal(
        proposer="FRANCE",
        powers=["FRANCE", "GERMANY", "ENGLAND"],
        accepted=["FRANCE"],
        season="Spring",
        year=1901,
        phase="Movement",
    )

    res = client.post(
        f"/api/admin/set-turn?game_id={game_id}",
        json={"season": "Winter", "year": 1901, "phase": "Adjustments"},
        headers=host_headers,
    )
    assert res.status_code == 200
    state = res.json()
    assert (state["season"], state["year"], state["phase"]) == ("Winter", 1901, "Adjustments")
    assert state["finalized_powers"] == []
    assert state["draw_proposal"] is None
    assert state["builds"] is not None
    assert state["retreats"] is None
    assert not any(
        o["order_type"] == "MOVE" for o in GAMES[game_id].model_dump()["orders"].values()
    )

    # Inject a BUILD_* order key and jump back to Movement: BUILD_* keys must be cleared.
    GAMES[game_id].orders["BUILD_FRANCE_PAR"] = Order(
        unit_id="BUILD_FRANCE_PAR",
        power="FRANCE",
        unit_type=UnitType.ARMY,
        origin="PAR",
        order_type=OrderType.BUILD,
        is_explicit=True,
    )
    GAMES[game_id].finalized_powers = ["FRANCE"]
    back_res = client.post(
        f"/api/admin/set-turn?game_id={game_id}",
        json={"season": "Spring", "year": 1902, "phase": "Movement"},
        headers=host_headers,
    )
    assert back_res.status_code == 200
    back_state = back_res.json()
    assert (back_state["season"], back_state["year"], back_state["phase"]) == (
        "Spring",
        1902,
        "Movement",
    )
    assert back_state["finalized_powers"] == []
    assert back_state["builds"] is None
    assert back_state["retreats"] is None
    assert not any(k.startswith("BUILD_") for k in GAMES[game_id].orders)


def test_set_turn_to_retreats_clears_builds_and_recomputes_retreats(sandbox_id):
    """Jumping from Adjustments to Retreats clears builds/BUILD_* keys and computes retreats."""
    GAMES[sandbox_id].orders["BUILD_FRANCE_PAR"] = Order(
        unit_id="BUILD_FRANCE_PAR",
        power="FRANCE",
        unit_type=UnitType.ARMY,
        origin="PAR",
        order_type=OrderType.BUILD,
        is_explicit=True,
    )
    res = client.post(
        f"/api/admin/set-turn?game_id={sandbox_id}",
        json={"season": "Spring", "year": 1901, "phase": "Retreats"},
    )
    assert res.status_code == 200
    state = res.json()
    assert (state["season"], state["year"], state["phase"]) == ("Spring", 1901, "Retreats")
    assert state["builds"] is None
    assert state["retreats"] is not None
    assert not any(k.startswith("BUILD_") for k in GAMES[sandbox_id].orders)


def test_rollback_admin_snapshot_restores_next_season_next_year_and_next_phase():
    """Rolling back to an Admin snapshot restores next_season, next_year, and next_phase together."""
    game_id, host_headers, _bob_headers, _carol_headers = _three_player_match()

    set_res = client.post(
        f"/api/admin/set-turn?game_id={game_id}",
        json={"season": "Winter", "year": 1902, "phase": "Adjustments"},
        headers=host_headers,
    )
    assert set_res.status_code == 200
    assert len(GAME_HISTORY[game_id]) == 1
    snap = GAME_HISTORY[game_id][0]
    assert snap.phase == "Admin"
    assert snap.season == "Spring"
    assert snap.year == 1901
    assert snap.admin_resolution is not None
    assert (
        snap.admin_resolution.next_season,
        snap.admin_resolution.next_year,
        snap.admin_resolution.next_phase,
    ) == ("Winter", 1902, "Adjustments")

    rb_res = client.post(
        f"/api/admin/rollback?game_id={game_id}",
        headers=host_headers,
        json={"snapshot_index": 0},
    )
    assert rb_res.status_code == 200
    restored = rb_res.json()
    assert (restored["season"], restored["year"], restored["phase"]) == (
        "Winter",
        1902,
        "Adjustments",
    )
    assert restored["builds"] is not None
    assert restored["finalized_powers"] == []
    assert restored["admin_resolution"] is None


def test_sandbox_rewind_admin_snapshot_restores_next_season_next_year_and_next_phase(sandbox_id):
    """Rewinding a sandbox to an Admin snapshot restores next_season, next_year, and next_phase."""
    set_res = client.post(
        f"/api/admin/set-turn?game_id={sandbox_id}",
        json={"season": "Winter", "year": 1902, "phase": "Adjustments"},
    )
    assert set_res.status_code == 200
    assert len(GAME_HISTORY[sandbox_id]) == 1

    rewind_res = client.post(
        f"/api/sandbox/rewind?game_id={sandbox_id}",
        json={"snapshot_index": 0},
    )
    assert rewind_res.status_code == 200
    restored = rewind_res.json()
    assert (restored["season"], restored["year"], restored["phase"]) == (
        "Winter",
        1902,
        "Adjustments",
    )
    assert restored["builds"] is not None
    assert restored["finalized_powers"] == []
    assert restored["admin_resolution"] is None


def test_rollback_admin_snapshot_falls_back_on_invalid_next_phase_or_season():
    """Invalid next_phase falls back to the first valid phase of next_season; invalid next_season is ignored."""
    game_id, host_headers, _bob_headers, _carol_headers = _three_player_match()

    # Case 1: valid next_season ("Fall"), invalid next_phase for Fall ("Adjustments")
    client.post(
        f"/api/admin/set-turn?game_id={game_id}",
        json={"season": "Fall", "year": 1902, "phase": "Movement"},
        headers=host_headers,
    )
    snap = GAME_HISTORY[game_id][0]
    assert snap.admin_resolution is not None
    snap.admin_resolution.next_phase = "Adjustments"

    rb_res = client.post(
        f"/api/admin/rollback?game_id={game_id}",
        headers=host_headers,
        json={"snapshot_index": 0},
    )
    assert rb_res.status_code == 200
    restored = rb_res.json()
    assert (restored["season"], restored["year"], restored["phase"]) == ("Fall", 1902, "Movement")

    # Case 2: invalid next_season ("Summer") keeps snapshot season ("Fall") and falls back to Movement
    client.post(
        f"/api/admin/set-turn?game_id={game_id}",
        json={"season": "Winter", "year": 1903, "phase": "Adjustments"},
        headers=host_headers,
    )
    snap2 = GAME_HISTORY[game_id][0]
    assert snap2.admin_resolution is not None
    snap2.admin_resolution.next_season = "Summer"
    snap2.admin_resolution.next_year = None
    snap2.admin_resolution.next_phase = "Adjustments"

    rb_res2 = client.post(
        f"/api/admin/rollback?game_id={game_id}",
        headers=host_headers,
        json={"snapshot_index": 0},
    )
    assert rb_res2.status_code == 200
    restored2 = rb_res2.json()
    assert (restored2["season"], restored2["year"], restored2["phase"]) == (
        "Fall",
        1902,
        "Movement",
    )


def test_rollback_clears_draw_proposal_from_snapshot():
    """Issue #946: rolling back a turn must not resurrect a pending draw proposal."""
    game_id, host_headers, bob_headers, _carol_headers = _three_player_match()

    propose_res = client.post(
        f"/api/games/{game_id}/draw/propose",
        json={"power": "GERMANY"},
        headers=bob_headers,
    )
    assert propose_res.status_code == 200
    assert GAMES[game_id].draw_proposal is not None

    adj_res = client.post(f"/api/adjudicate?game_id={game_id}", headers=host_headers)
    assert adj_res.status_code == 200
    assert adj_res.json()["draw_proposal"] is None

    rb_res = client.post(f"/api/admin/rollback?game_id={game_id}", headers=host_headers)
    assert rb_res.status_code == 200
    assert rb_res.json()["draw_proposal"] is None
    assert GAMES[game_id].draw_proposal is None
