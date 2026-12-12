"""Self-service data export (`GET /api/account/export`, #693): what the file holds, the rate
limit, and that a failed read answers 503 rather than a partial file."""

import pytest
from domain.game_state import AdminActionLogEntry
from security.auth_rate_limit import ACCOUNT_EXPORT_LIMITER
from storage.store import GAMES
from tests.integration.api.helpers import _auth_headers, _order_payload, client

ALICE = _auth_headers("alice", "alice@test.com")
BOB = _auth_headers("bob", "bob@test.com")


@pytest.fixture(autouse=True)
def fresh_export_limit(forget_games_made_by_test):
    ACCOUNT_EXPORT_LIMITER.reset()
    yield
    ACCOUNT_EXPORT_LIMITER.reset()


def _match(host=ALICE, power="FRANCE", name="Export Test") -> str:
    res = client.post(
        "/api/games",
        headers=host,
        json={"name": name, "creator_power": power, "display_name": "Envoy"},
    )
    assert res.status_code == 200, res.text
    return res.json()["game_id"]


def _join(game_id: str, headers=BOB, power="ENGLAND") -> None:
    res = client.post(
        f"/api/games/{game_id}/join",
        headers=headers,
        json={"power": power, "display_name": "Envoy"},
    )
    assert res.status_code == 200, res.text


def _log(actor_id: str, line: str) -> AdminActionLogEntry:
    return AdminActionLogEntry(
        id=f"log-{actor_id}",
        timestamp="2026-12-01T00:00:00Z",
        actor_id=actor_id,
        actor="Someone",
        season="Spring",
        year=1901,
        phase="Movement",
        summary_lines=[line],
        acknowledged_by=["alice", "bob", "FRANCE"],
    )


def _export(headers=ALICE) -> dict:
    ACCOUNT_EXPORT_LIMITER.reset()
    res = client.get("/api/account/export", headers=headers)
    assert res.status_code == 200, res.text
    return res.json()


def test_a_guest_cannot_export():
    assert client.get("/api/account/export").status_code == 401


def test_the_export_is_a_downloadable_file_that_is_never_cached():
    res = client.get("/api/account/export", headers=ALICE)
    assert res.status_code == 200
    assert res.headers["content-disposition"].startswith("attachment;")
    assert "no-store" in res.headers["cache-control"]
    assert res.json()["account"]["user_id"] == "alice"


def test_the_export_holds_the_players_seats_resolved_orders_and_admin_actions():
    gid = _match()
    _join(gid)
    order = _order_payload()  # France: Paris to Burgundy
    res = client.post(f"/api/order?game_id={gid}", headers=ALICE, json={"order": order})
    assert res.status_code == 200
    assert client.post(f"/api/adjudicate?game_id={gid}", headers=ALICE).status_code == 200
    GAMES[gid].admin_log.extend([_log("alice", "Paused the clock"), _log("bob", "Bob's action")])

    game = next(g for g in _export()["games"] if g["game_id"] == gid)
    assert game["name"] == "Export Test"
    assert game["is_host"] is True
    assert game["map_id"] and game["rules"]
    [seat] = game["seats"]
    assert seat["power"] == "FRANCE"
    assert seat["result"] == "in_progress"
    [turn] = seat["orders"]
    assert (turn["season"], turn["year"], turn["phase"]) == ("Spring", 1901, "Movement")
    assert {o["power"] for o in turn["orders"]} == {"FRANCE"}
    assert any(o["unit_id"] == "FRA_A_PAR" and o["target"] == "BUR" for o in turn["orders"])
    # Only the admin actions Alice took (forcing the turn and the clock), without any account id.
    lines = [line for a in game["admin_actions"] for line in a["summary_lines"]]
    assert any("Force-resolved" in line for line in lines)
    assert "Paused the clock" in lines and "Bob's action" not in lines
    for action in game["admin_actions"]:
        assert action["actor_id"] is None
        assert "bob" not in action["acknowledged_by"]


def test_the_export_holds_saved_sandbox_boards():
    from tests.integration.security.helpers import ALICE_ID, alice_headers

    gid = client.post("/api/games/solo-sandbox", headers=alice_headers()).json()["state"]["game_id"]
    saved = client.post(
        f"/api/games/save-sandbox?game_id={gid}",
        json={"name": "My Plan", "user_id": ALICE_ID, "email": "alice@test.com"},
        headers=alice_headers(),
    )
    assert saved.status_code == 200, saved.text

    export = _export(alice_headers())
    assert export["account"]["user_id"] == ALICE_ID
    sandbox = next(s for s in export["sandboxes"] if s["game_id"] == gid)
    assert sandbox["name"] == "My Plan"
    assert sandbox["units"] and sandbox["ownership"]
    assert gid not in {g["game_id"] for g in export["games"]}


def test_one_export_per_account_every_few_minutes():
    assert client.get("/api/account/export", headers=ALICE).status_code == 200
    assert client.get("/api/account/export", headers=ALICE).status_code == 429
    # The limit is per account, not per address.
    assert client.get("/api/account/export", headers=BOB).status_code == 200


def test_a_failed_game_read_answers_503_and_does_not_use_up_the_limit(monkeypatch):
    _match()

    async def unavailable(user_id, client=None):
        from storage.supabase import SupabaseUnavailable

        raise SupabaseUnavailable("down")

    monkeypatch.setattr("storage.supabase.is_persistence_enabled", lambda: True)
    monkeypatch.setattr("storage.supabase.load_account_game_ids", unavailable)
    res = client.get("/api/account/export", headers=ALICE)
    assert res.status_code == 503
    assert "nothing was exported" in res.json()["detail"]

    monkeypatch.setattr("storage.supabase.is_persistence_enabled", lambda: False)
    assert client.get("/api/account/export", headers=ALICE).status_code == 200


def test_a_failed_account_read_answers_503(monkeypatch):
    async def unavailable(user_id, client=None):
        from storage.supabase import SupabaseUnavailable

        raise SupabaseUnavailable("down")

    monkeypatch.setattr("storage.supabase.load_auth_user", unavailable)
    assert client.get("/api/account/export", headers=ALICE).status_code == 503


def test_the_account_comes_from_supabase_auth(monkeypatch):
    async def auth_user(user_id, client=None):
        return {
            "id": user_id,
            "email": "alice@test.com",
            "created_at": "2026-01-02T03:04:05Z",
            "user_metadata": {"display_prefs": {"theme": "dark"}},
        }

    monkeypatch.setattr("storage.supabase.load_auth_user", auth_user)
    account = _export()["account"]
    assert account["email"] == "alice@test.com"
    assert account["created_at"] == "2026-01-02T03:04:05Z"
    assert account["user_metadata"] == {"display_prefs": {"theme": "dark"}}


def test_a_finished_game_says_who_won_and_who_lost():
    import asyncio

    from tests.integration.api.test_game_over import _win_game

    gid = _match()
    _join(gid)
    asyncio.run(_win_game(gid))

    alice = next(g for g in _export()["games"] if g["game_id"] == gid)
    bob = next(g for g in _export(BOB)["games"] if g["game_id"] == gid)
    assert alice["winner"] == "FRANCE"
    assert alice["seats"][0]["result"] == "won"
    assert bob["seats"][0]["result"] == "lost"
    assert bob["is_host"] is False
