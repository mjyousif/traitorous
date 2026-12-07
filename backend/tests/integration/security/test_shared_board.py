"""The shared default board (`DEFAULT_GAME_ID`) and the lobby's New Sandbox.

Every visitor sees the same default board, so a hosted server keeps it read-only: otherwise one
visitor could change the board everyone else opens. The lobby's New Sandbox never copies it: it
saves a fresh standard board, whatever state the shared board is in.
"""

import time

import jwt
import pytest
from domain.ids import DEFAULT_GAME_ID
from fastapi.testclient import TestClient
from main import app
from scenarios.presets import build_scenario
from security.secrecy import saved_sandbox_guard
from storage.phases import GAME_HISTORY
from storage.store import GAMES

JWT_SECRET = "test-secret-at-least-32-chars-long-12345"
ALICE_ID = "00000000-0000-0000-0000-00000000a11c"

client = TestClient(app)


def alice() -> dict:
    payload = {
        "sub": ALICE_ID,
        "email": "alice@test.com",
        "aud": "authenticated",
        "exp": time.time() + 3600,
    }
    return {"Authorization": f"Bearer {jwt.encode(payload, JWT_SECRET, algorithm='HS256')}"}


MOVE_PAR_BUR = {
    "order": {
        "unit_id": "FRA_A_PAR",
        "power": "FRANCE",
        "unit_type": "A",
        "origin": "PAR",
        "order_type": "MOVE",
        "target": "BUR",
        "is_explicit": True,
    }
}


@pytest.fixture(autouse=True)
def fresh_default_board(forget_games_made_by_test):
    def reset():
        GAMES[DEFAULT_GAME_ID] = build_scenario("standard_1901", "FRANCE", DEFAULT_GAME_ID)
        GAME_HISTORY[DEFAULT_GAME_ID] = []

    reset()
    yield
    reset()


@pytest.fixture
def hosted(monkeypatch):
    monkeypatch.setenv("K_SERVICE", "traitorous")


# --- New Sandbox ---------------------------------------------------------------------------


def test_new_sandbox_ignores_what_anyone_did_to_the_shared_board():
    assert client.post("/api/order", json=MOVE_PAR_BUR).status_code == 200
    assert client.post("/api/adjudicate").status_code == 200
    assert GAMES[DEFAULT_GAME_ID].season == "Fall"

    res = client.post("/api/games/new-sandbox", json={"name": "Fresh"}, headers=alice())
    assert res.status_code == 200, res.text
    summary = res.json()
    assert summary["game_id"].startswith("saved_")
    assert summary["name"] == "Fresh"
    assert summary["is_sandbox"] is True and summary["is_draft"] is False

    copy = GAMES[summary["game_id"]]
    clean = build_scenario("standard_1901", "FRANCE", summary["game_id"])
    assert (copy.season, copy.year, copy.phase) == ("Spring", 1901, "Movement")
    assert copy.orders == clean.orders
    assert not any(o.is_explicit for o in copy.orders.values())
    assert copy.finalized_powers == []
    assert {u.id: u.province for u in copy.units} == {u.id: u.province for u in clean.units}


def test_new_sandbox_needs_an_account():
    res = client.post("/api/games/new-sandbox", json={"name": "Fresh"})
    assert res.status_code == 401


def test_new_sandbox_works_on_a_hosted_server(hosted):
    res = client.post("/api/games/new-sandbox", json={"name": "Fresh"}, headers=alice())
    assert res.status_code == 200, res.text


# --- The shared board on a hosted server ----------------------------------------------------

BOARD_EDIT = {
    "expected_revision": 0,
    "expected_season": "Spring",
    "expected_year": 1901,
    "expected_phase": "Movement",
    "units": [],
    "ownership": {},
}

WRITES = [
    ("/api/order", MOVE_PAR_BUR),
    ("/api/orders/batch", {"power": "FRANCE", "orders": [MOVE_PAR_BUR["order"]]}),
    ("/api/orders/clear-all", {"power": "FRANCE"}),
    ("/api/finalize", {"power": "FRANCE", "force": True}),
    ("/api/unfinalize", {"power": "FRANCE"}),
    ("/api/adjudicate", None),
    ("/api/simulate", None),
    ("/api/power", {"power": "ENGLAND"}),
    ("/api/scenario", {"scenario_id": "standard_1901", "active_power": "ENGLAND"}),
    ("/api/sandbox/enter", {"power": "FRANCE"}),
    ("/api/sandbox/exit", {"power": "FRANCE"}),
    ("/api/sandbox/clear-foreign", {"power": "FRANCE"}),
    ("/api/admin/rollback", {"snapshot_index": 0}),
    ("/api/admin/set-turn", {"season": "Fall", "year": 1905, "phase": "Movement"}),
    ("/api/admin/board-edit", BOARD_EDIT),
    ("/api/games/save-sandbox", {"name": "Copy", "user_id": ALICE_ID}),
]


@pytest.mark.parametrize("named", [False, True], ids=["default", "named"])
@pytest.mark.parametrize("path,body", WRITES, ids=[w[0] for w in WRITES])
def test_hosted_server_refuses_writes_to_the_shared_board(hosted, path, body, named):
    before = GAMES[DEFAULT_GAME_ID].model_dump()
    url = f"{path}?game_id={DEFAULT_GAME_ID}" if named else path
    res = client.post(url, json=body, headers=alice())
    assert res.status_code == 403, res.text
    assert GAMES[DEFAULT_GAME_ID].model_dump() == before


def test_hosted_server_still_shows_the_shared_board(hosted):
    res = client.get(f"/api/game?game_id={DEFAULT_GAME_ID}")
    assert res.status_code == 200


def test_local_server_still_lets_anyone_drive_the_shared_board():
    assert client.post("/api/order", json=MOVE_PAR_BUR).status_code == 200
    assert GAMES[DEFAULT_GAME_ID].orders["FRA_A_PAR"].target == "BUR"
    res = client.post(
        "/api/scenario", json={"scenario_id": "standard_1901", "active_power": "ENGLAND"}
    )
    assert res.status_code == 200


def test_every_guarded_router_also_guards_the_shared_board():
    # main.py adds both guards to each router it includes, so a new write route cannot forget.
    for route in app.routes:
        include = getattr(route, "include_context", None)
        if include is None:
            continue
        deps = {d.dependency for d in include.dependencies}
        if saved_sandbox_guard in deps:
            from security.shared_board import shared_board_guard

            assert shared_board_guard in deps
