"""Regression tests for private-match metadata and host UUID leaks (#855).

Covers:
- `GET /api/admin/status`
- `POST /api/simulate`
- `GET /api/search`
- `POST /api/sandbox/exit`
"""

import pytest
from storage.store import GAME_SUMMARIES, GAMES, PRIVATE_SANDBOXES
from tests.integration.security.helpers import (
    ALICE_ID,
    alice_headers,
    auth_headers,
    bob_headers,
    client,
    secret_plan_match,
)

CAROL_ID = "00000000-0000-0000-0000-00000000c420"
PASSCODE = "Secret1901"

pytestmark = pytest.mark.usefixtures("forget_games_made_by_test")


def _carol_headers() -> dict:
    return auth_headers(CAROL_ID, "carol@test.com")


def test_admin_status_blocks_private_match_and_scrubs_host_uuid():
    gid = secret_plan_match(private=True)
    # Advance once so history_count > 0 and can_rollback is True.
    assert client.post(f"/api/adjudicate?game_id={gid}", headers=alice_headers()).status_code == 200

    # Unauthenticated caller and outsider Carol cannot read admin/status without passcode.
    for hdrs in ({}, _carol_headers()):
        res = client.get(f"/api/admin/status?game_id={gid}", headers=hdrs)
        assert res.status_code == 403
        assert ALICE_ID not in res.text

    # With the right passcode, non-creator can access but never sees the host's raw UUID.
    with_pass = client.get(
        f"/api/admin/status?game_id={gid}",
        headers={"X-Passcode": PASSCODE},
    )
    assert with_pass.status_code == 200
    assert with_pass.json()["is_creator"] is False
    assert with_pass.json()["creator_id"] is None
    assert with_pass.json()["history_entries"] == []

    # Seated non-creator Bob can access without passcode, and still never sees host UUID.
    bob_res = client.get(f"/api/admin/status?game_id={gid}", headers=bob_headers())
    assert bob_res.status_code == 200
    assert bob_res.json()["is_creator"] is False
    assert bob_res.json()["creator_id"] is None
    assert bob_res.json()["history_entries"] == []

    # Host Alice sees her own creator_id and history entries.
    alice_res = client.get(f"/api/admin/status?game_id={gid}", headers=alice_headers())
    assert alice_res.status_code == 200
    assert alice_res.json()["is_creator"] is True
    assert alice_res.json()["creator_id"] == ALICE_ID
    assert alice_res.json()["history_count"] == 1
    assert len(alice_res.json()["history_entries"]) == 1


def test_admin_status_fails_closed_when_summary_missing():
    gid = secret_plan_match(private=True)
    del GAME_SUMMARIES[gid]

    for hdrs in ({}, alice_headers(), bob_headers()):
        res = client.get(f"/api/admin/status?game_id={gid}", headers=hdrs)
        assert res.status_code == 403


def test_simulate_blocks_private_match_without_passcode_and_returns_409_when_finished():
    gid = secret_plan_match(private=True)

    # Unauthenticated caller and outsider Carol are refused without passcode.
    for hdrs in ({}, _carol_headers()):
        res = client.post(f"/api/simulate?game_id={gid}", headers=hdrs)
        assert res.status_code == 403
        assert "new_units" not in res.text

    # Outsider with the right passcode gets a masked preview.
    with_pass = client.post(
        f"/api/simulate?game_id={gid}",
        headers={"X-Passcode": PASSCODE},
    )
    assert with_pass.status_code == 200
    assert "new_units" in with_pass.json()

    # Seated Bob can simulate without passcode.
    bob_res = client.post(f"/api/simulate?game_id={gid}", headers=bob_headers())
    assert bob_res.status_code == 200

    # Mark the game finished: authorized caller gets 409 (not 500); outsider still gets 403.
    GAMES[gid].winner = "FRANCE"
    GAME_SUMMARIES[gid].status = "completed"
    GAME_SUMMARIES[gid].winner = "FRANCE"

    assert client.post(f"/api/simulate?game_id={gid}").status_code == 403
    finished_res = client.post(f"/api/simulate?game_id={gid}", headers=alice_headers())
    assert finished_res.status_code == 409


def test_search_redacts_private_passcode_match_for_outsiders_on_exact_id():
    gid = secret_plan_match(private=True)
    GAMES[gid].season = "Fall"
    GAMES[gid].year = 1904
    GAMES[gid].phase = "Retreats"
    GAMES[gid].winner = "FRANCE"
    summary = GAME_SUMMARIES[gid]
    summary.name = "TopSecret Operation"
    summary.season = "Fall"
    summary.year = 1904
    summary.phase = "Retreats"
    summary.status = "completed"
    summary.winner = "FRANCE"

    for hdrs in ({}, _carol_headers()):
        res = client.get(f"/api/search?q={gid}&type=games", headers=hdrs)
        assert res.status_code == 200
        hits = res.json()["games"]
        assert len(hits) == 1
        hit = hits[0]
        assert hit["game_id"] == gid
        assert hit["name"] == "Private campaign"
        assert hit["season"] == "Spring"
        assert hit["year"] == 1901
        assert hit["phase"] == "Movement"
        assert hit["player_count"] == 0
        assert hit["open_powers"] == []
        assert hit["winner"] is None
        assert hit["has_passcode"] is True

    # Participant Bob still sees full details on exact ID match.
    bob_res = client.get(f"/api/search?q={gid}&type=games", headers=bob_headers())
    assert bob_res.status_code == 200
    bob_hit = bob_res.json()["games"][0]
    assert bob_hit["name"] == "TopSecret Operation"
    assert bob_hit["season"] == "Fall"
    assert bob_hit["year"] == 1904
    assert bob_hit["phase"] == "Retreats"
    assert bob_hit["player_count"] == 2
    assert bob_hit["winner"] == "FRANCE"


def test_sandbox_exit_blocks_private_match_for_non_seat_holder_without_passcode():
    gid = secret_plan_match(private=True)
    enter_res = client.post(
        f"/api/sandbox/enter?game_id={gid}",
        json={"power": "GERMANY"},
        headers=bob_headers(),
    )
    assert enter_res.status_code == 200
    sandbox_id = enter_res.json()["game_id"]
    assert sandbox_id in PRIVATE_SANDBOXES

    # Unauthenticated caller and outsider Carol cannot exit Bob's sandbox to read the private match.
    for hdrs in ({}, _carol_headers()):
        res = client.post(
            f"/api/sandbox/exit?game_id={sandbox_id}",
            json={"power": "GERMANY"},
            headers=hdrs,
        )
        assert res.status_code == 403
        assert "units" not in res.text
        assert sandbox_id in PRIVATE_SANDBOXES

    # With the passcode, an outsider gets only the masked match view.
    with_pass = client.post(
        f"/api/sandbox/exit?game_id={sandbox_id}",
        json={"power": "GERMANY"},
        headers={"X-Passcode": PASSCODE},
    )
    assert with_pass.status_code == 200
    assert with_pass.json()["orders"]["FRA_A_PAR"]["order_type"] == "HOLD"

    # Seat holder Bob can exit his own sandbox normally without a passcode.
    bob_exit = client.post(
        f"/api/sandbox/exit?game_id={sandbox_id}",
        json={"power": "GERMANY"},
        headers=bob_headers(),
    )
    assert bob_exit.status_code == 200
    assert bob_exit.json()["game_id"] == gid


def test_pre_auth_state_guards_do_not_leak_private_match_state(monkeypatch):
    monkeypatch.setenv("ENVIRONMENT", "production")
    gid = secret_plan_match(private=True)
    GAME_SUMMARIES[gid].rules.inactive_powers = ["ITALY"]
    GAMES[gid].rules.inactive_powers = ["ITALY"]
    GAMES[gid].season = "Fall"
    GAMES[gid].year = 1903
    GAMES[gid].winner = "FRANCE"
    GAME_SUMMARIES[gid].status = "completed"
    GAME_SUMMARIES[gid].winner = "FRANCE"

    dummy_order = {
        "unit_id": "FAKE_UNIT",
        "power": "AUSTRIA",
        "unit_type": "A",
        "origin": "VIE",
        "order_type": "HOLD",
        "is_explicit": True,
    }

    # Unauthenticated callers always get 401 regardless of winner, stale turn, empty seat, or unit id.
    for path, body in (
        (f"/api/order?game_id={gid}", {"order": dummy_order, "turn": "Spring 1901 Movement"}),
        (
            f"/api/order?game_id={gid}",
            {"order": {**dummy_order, "unit_id": "FRA_A_PAR"}, "turn": "Spring 1901 Movement"},
        ),
        (
            f"/api/orders/batch?game_id={gid}",
            {"power": "AUSTRIA", "orders": [], "turn": "Spring 1901 Movement"},
        ),
        (f"/api/orders/clear-all?game_id={gid}", {"power": "AUSTRIA"}),
        (f"/api/finalize?game_id={gid}", {"power": "AUSTRIA", "turn": "Spring 1901 Movement"}),
        (f"/api/unfinalize?game_id={gid}", {"power": "AUSTRIA"}),
        (f"/api/games/{gid}/surrender", {"power": "AUSTRIA"}),
        (f"/api/games/{gid}/acknowledge-game-over", {}),
        (f"/api/admin/rollback?game_id={gid}", {}),
    ):
        res = client.post(path, json=body)
        assert res.status_code == 401, f"{path} returned {res.status_code}: {res.text}"
        assert "FRANCE" not in res.text
        assert "Fall 1903" not in res.text

    # Signed-in outsider Carol gets 403 before winner/turn/inactive-power/pregame details.
    for path, body in (
        (f"/api/order?game_id={gid}", {"order": dummy_order, "turn": "Spring 1901 Movement"}),
        (f"/api/orders/batch?game_id={gid}", {"power": "AUSTRIA", "orders": []}),
        (f"/api/orders/clear-all?game_id={gid}", {"power": "AUSTRIA"}),
        (f"/api/finalize?game_id={gid}", {"power": "AUSTRIA", "turn": "Spring 1901 Movement"}),
        (f"/api/unfinalize?game_id={gid}", {"power": "AUSTRIA"}),
        (f"/api/games/{gid}/join", {"power": "ITALY"}),
        (f"/api/games/{gid}/surrender", {"power": "AUSTRIA"}),
        (f"/api/games/{gid}/acknowledge-game-over", {}),
        (f"/api/admin/rollback?game_id={gid}", {}),
    ):
        res = client.post(path, json=body, headers=_carol_headers())
        assert res.status_code == 403, f"{path} returned {res.status_code}: {res.text}"
        assert "FRANCE" not in res.text
        assert "Fall 1903" not in res.text
        assert "sits out" not in res.text


def test_private_waiting_room_press_and_hosted_sandbox_clear_foreign_do_not_leak(monkeypatch):
    gid = secret_plan_match(private=True)
    GAME_SUMMARIES[gid].status = "pregame"

    press_res = client.get(f"/api/press?game_id={gid}")
    assert press_res.status_code == 403
    assert "waiting room" not in press_res.json()["detail"].lower()

    monkeypatch.setenv("ENVIRONMENT", "production")
    for path in ("/api/sandbox/clear-foreign", "/api/sandbox/exit"):
        sbx_res = client.post(f"{path}?game_id={gid}", json={"power": "FRANCE"})
        assert sbx_res.status_code == 401, f"{path} returned {sbx_res.status_code}: {sbx_res.text}"
    rewind_res = client.post(f"/api/sandbox/rewind?game_id={gid}", json={"snapshot_index": 0})
    assert rewind_res.status_code == 401


def test_search_hides_private_match_from_host_banned_user_and_masks_open_seat_action():
    from domain.game_state import GameBan, GameParticipant

    gid = secret_plan_match(private=True)
    summary = GAME_SUMMARIES[gid]
    # Fill all 7 seats so open_powers is empty; redacted action for active matches must stay "join".
    for power in ("AUSTRIA", "ENGLAND", "ITALY", "RUSSIA", "TURKEY"):
        summary.participants[power] = GameParticipant(
            user_id=f"00000000-0000-0000-0000-00000000f{power[:3].lower()}",
            display_name=power.title(),
            power=power,
            joined_at="2026-01-01T00:00:00Z",
        )
    full_hit = client.get(f"/api/search?q={gid}&type=games", headers=_carol_headers()).json()[
        "games"
    ]
    assert len(full_hit) == 1
    assert full_hit[0]["action"] == "join"

    # Host-banned user must not discover the private match even by exact code.
    summary.bans.append(
        GameBan(
            user_id=CAROL_ID,
            display_name="Carol",
            reason="host_ban",
            banned_by=ALICE_ID,
            banned_at="2026-01-01T00:00:00Z",
        )
    )
    banned_hits = client.get(f"/api/search?q={gid}&type=games", headers=_carol_headers()).json()[
        "games"
    ]
    assert banned_hits == []

    # Completed redacted match shows "spectate".
    summary.status = "completed"
    summary.winner = "FRANCE"
    GAMES[gid].winner = "FRANCE"
    done_hit = client.get(f"/api/search?q={gid}&type=games").json()["games"]
    assert len(done_hit) == 1
    assert done_hit[0]["action"] == "spectate"


def test_third_pass_auth_ordering_for_seats_power_reset_and_save_sandbox(monkeypatch):
    gid = secret_plan_match(private=True)
    # Non-participant Carol gets 403 on release-seat / hide before lifecycle 409.
    assert (
        client.post(
            f"/api/games/{gid}/release-seat",
            json={"user_id": CAROL_ID},
            headers=_carol_headers(),
        ).status_code
        == 403
    )
    assert (
        client.post(
            f"/api/games/{gid}/hide",
            json={"user_id": CAROL_ID},
            headers=_carol_headers(),
        ).status_code
        == 403
    )

    monkeypatch.setenv("ENVIRONMENT", "production")
    # Unauthenticated POST /api/power returns 401 before invalid-power 422 leaks map_id.
    pwr_res = client.post(f"/api/power?game_id={gid}", json={"power": "NOT_A_POWER"})
    assert pwr_res.status_code == 401
    assert "europe_1901" not in pwr_res.text

    # Unauthenticated hosted POST /api/sandbox/reset returns 401 before live-match 409.
    reset_res = client.post(f"/api/sandbox/reset?game_id={gid}")
    assert reset_res.status_code == 401

    # Unauthenticated hosted POST /api/games/save-sandbox returns 401 before missing-game 404.
    save_res = client.post(
        "/api/games/save-sandbox?game_id=does_not_exist",
        json={"name": "Peek", "user_id": CAROL_ID},
    )
    assert save_res.status_code == 401
