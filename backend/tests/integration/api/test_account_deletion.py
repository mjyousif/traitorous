"""Self-service account deletion (`DELETE /api/account`, #591).

Deleting one account must leave every other player's match, history and stats as they were: the
deleted player's live seats fall into civil disorder, their finished seats stay but name no
account, and the sandboxes they own go away.
"""

import asyncio

import pytest
from domain.game_state import AdminActionLogEntry
from domain.ids import DELETED_ACCOUNT_ID, DELETED_ACCOUNT_NAME
from security.auth import DELETED_ACCOUNT_IDS as DELETED_USER_IDS
from security.auth import clear_account_auth_caches
from storage.profiles import PROFILE_NAMES
from storage.store import GAME_SUMMARIES, GAMES
from tests.integration.api.helpers import _auth_headers, _order_payload, client
from tests.integration.api.test_game_over import _win_game

ALICE = _auth_headers("alice", "alice@test.com")
BOB = _auth_headers("bob", "bob@test.com")


@pytest.fixture(autouse=True)
def forget_deleted_accounts(forget_games_made_by_test):
    yield
    clear_account_auth_caches()


def _match(host=ALICE, power="FRANCE", name="Deletion Test") -> str:
    res = client.post(
        "/api/games",
        headers=host,
        json={"name": name, "creator_power": power, "display_name": "Envoy"},
    )
    assert res.status_code == 200
    return res.json()["game_id"]


def _join(game_id: str, headers=BOB, power="ENGLAND") -> None:
    res = client.post(
        f"/api/games/{game_id}/join",
        headers=headers,
        json={"power": power, "display_name": "Envoy"},
    )
    assert res.status_code == 200


def test_delete_account_requires_sign_in():
    assert client.delete("/api/account").status_code == 401


def test_deleting_one_account_leaves_the_other_players_live_match_intact():
    gid = _match()
    _join(gid)
    assert (
        client.post(
            f"/api/order?game_id={gid}",
            headers=BOB,
            json={
                "order": _order_payload(
                    unit_id="ENG_F_LON", power="ENGLAND", unit_type="F", origin="LON", target="NTH"
                )
            },
        ).status_code
        == 200
    )
    history_before = client.get(f"/api/history?game_id={gid}", headers=BOB).json()

    res = client.delete("/api/account", headers=ALICE)
    assert res.status_code == 200, res.text
    assert res.json()["status"] == "deleted"

    summary = GAME_SUMMARIES[gid]
    assert "FRANCE" not in summary.participants
    assert summary.participants["ENGLAND"].user_id == "bob"
    assert summary.creator_id is None
    assert summary.status == "waiting"
    game = GAMES[gid]
    # France stands in civil disorder: every unit holds by default.
    french = [o for o in game.orders.values() if o.power == "FRANCE"]
    assert french and all(o.order_type == "HOLD" and not o.is_explicit for o in french)

    # Bob still plays: his seat, his orders and the match's history are untouched.
    view = client.get(f"/api/game?game_id={gid}", headers=BOB)
    assert view.status_code == 200
    assert view.json()["state"]["orders"]["ENG_F_LON"]["target"] == "NTH"
    assert client.get(f"/api/history?game_id={gid}", headers=BOB).json() == history_before
    mine = client.get("/api/games/mine", headers=BOB).json()
    assert gid in {g["game_id"] for g in mine}


def test_one_player_cannot_delete_another_account():
    gid = _match()
    _join(gid)

    # A body naming someone else is ignored: identity comes from the token alone.
    res = client.request("DELETE", "/api/account", headers=BOB, json={"user_id": "alice"})
    assert res.status_code == 200

    summary = GAME_SUMMARIES[gid]
    assert summary.participants["FRANCE"].user_id == "alice"
    assert summary.creator_id == "alice"
    assert "ENGLAND" not in summary.participants
    # Alice is untouched and can still act; Bob's old token no longer works.
    assert client.get("/api/games/mine", headers=ALICE).status_code == 200
    assert client.get("/api/games/mine", headers=BOB).status_code == 401
    assert client.delete("/api/account", headers=BOB).status_code == 401


def test_finished_game_keeps_the_seat_but_names_no_account():
    gid = _match()
    _join(gid)
    asyncio.run(_win_game(gid))
    assert GAMES[gid].winner == "FRANCE"
    stats_before = client.get(f"/api/history/stats?game_id={gid}", headers=BOB)
    assert stats_before.status_code == 200

    assert client.delete("/api/account", headers=ALICE).status_code == 200

    summary = GAME_SUMMARIES[gid]
    seat = summary.participants["FRANCE"]
    assert seat.user_id == DELETED_ACCOUNT_ID
    assert summary.creator_id is None
    assert summary.participants["ENGLAND"].user_id == "bob"
    assert GAMES[gid].winner == "FRANCE"
    stats_after = client.get(f"/api/history/stats?game_id={gid}", headers=BOB)
    assert stats_after.status_code == 200
    # The numbers are untouched; only the deleted player's name is gone.
    before, after = stats_before.json(), stats_after.json()
    assert after["powers"]["FRANCE"]["player_name"] == "Former envoy"
    for body in (before, after):
        body["powers"]["FRANCE"].pop("player_name")
    assert after == before
    assert gid in {g["game_id"] for g in client.get("/api/games/mine", headers=BOB).json()}


def test_deleted_seat_cannot_be_claimed_by_a_guest():
    gid = _match()
    _join(gid)
    asyncio.run(_win_game(gid))
    assert client.delete("/api/account", headers=ALICE).status_code == 200

    res = client.post(
        f"/api/games/{gid}/acknowledge-game-over", json={"user_id": DELETED_ACCOUNT_ID}
    )
    assert res.status_code in (401, 403)
    res = client.post(
        f"/api/games/{gid}/hide", json={"user_id": DELETED_ACCOUNT_ID, "power": "FRANCE"}
    )
    assert res.status_code in (401, 403)


def test_owned_sandboxes_are_deleted():
    res = client.post("/api/games/solo-sandbox", headers=ALICE)
    assert res.status_code == 200
    sandbox_id = res.json()["summary"]["game_id"]
    assert sandbox_id in GAMES

    assert client.delete("/api/account", headers=ALICE).status_code == 200
    assert sandbox_id not in GAMES
    assert sandbox_id not in GAME_SUMMARIES


def test_admin_log_forgets_the_deleted_account():
    gid = _match()
    _join(gid)
    GAMES[gid].admin_log.append(
        AdminActionLogEntry(
            id="log1",
            timestamp="2026-12-01T00:00:00Z",
            actor_id="alice",
            actor="Alice",
            season="Spring",
            year=1901,
            phase="Movement",
            summary_lines=["Moved a unit"],
            acknowledged_by=["alice", "bob", "FRANCE"],
        )
    )

    assert client.delete("/api/account", headers=ALICE).status_code == 200
    entry = GAMES[gid].admin_log[0]
    assert entry.actor_id is None
    assert "alice" not in entry.acknowledged_by
    assert "bob" in entry.acknowledged_by


def test_profile_caches_are_forgotten():
    PROFILE_NAMES["alice"] = "Talleyrand"
    assert client.delete("/api/account", headers=ALICE).status_code == 200
    assert "alice" not in PROFILE_NAMES


def test_failed_game_read_changes_nothing(monkeypatch):
    gid = _match()
    _join(gid)

    async def unavailable(user_id, client=None):
        from storage.supabase import SupabaseUnavailable

        raise SupabaseUnavailable("down")

    monkeypatch.setattr("storage.supabase.is_persistence_enabled", lambda: True)
    monkeypatch.setattr("storage.supabase.load_account_game_ids", unavailable)

    res = client.delete("/api/account", headers=ALICE)
    assert res.status_code == 503
    assert GAME_SUMMARIES[gid].participants["FRANCE"].user_id == "alice"
    assert "alice" not in DELETED_USER_IDS


def test_failed_auth_delete_changes_nothing(monkeypatch):
    gid = _match()
    _join(gid)
    scrubbed: list[str] = []

    async def no_games(user_id, client=None):
        return set()

    async def scrub(user_id, client=None):
        scrubbed.append(user_id)
        return True

    async def refuse(user_id, client=None):
        return False

    monkeypatch.setattr("storage.supabase.is_persistence_enabled", lambda: True)
    monkeypatch.setattr("storage.supabase.load_account_game_ids", no_games)
    monkeypatch.setattr("storage.supabase.forget_account_in_db", scrub)
    monkeypatch.setattr("storage.supabase.delete_auth_user", refuse)

    res = client.delete("/api/account", headers=ALICE)
    assert res.status_code == 502
    assert "still active" in res.json()["detail"]
    assert "nothing was changed" not in res.json()["detail"]
    assert scrubbed == ["alice"]
    assert GAME_SUMMARIES[gid].participants["FRANCE"].user_id == "alice"
    assert client.get("/api/games/mine", headers=ALICE).status_code == 200


def test_surrendered_player_deleting_account_scrubs_surrendered_history():
    from storage.supabase_codec import serialize_participant_for_rpc

    gid = _match()
    _join(gid)
    assert (
        client.post(
            f"/api/games/{gid}/join",
            json={"power": "ITALY", "user_id": "carol", "display_name": "Carol"},
            headers=_auth_headers("carol", "carol@test.com"),
        ).status_code
        == 200
    )
    assert (
        client.post(
            f"/api/games/{gid}/surrender",
            json={"power": "FRANCE", "user_id": "alice"},
            headers=ALICE,
        ).status_code
        == 200
    )

    res = client.delete("/api/account", headers=ALICE)
    assert res.status_code == 200
    assert gid in GAMES
    surrendered = GAME_SUMMARIES[gid].surrendered_participants
    assert len(surrendered) == 1
    assert surrendered[0].user_id == DELETED_ACCOUNT_ID
    assert surrendered[0].display_name == DELETED_ACCOUNT_NAME
    rpc_row = serialize_participant_for_rpc(surrendered[0], is_finalized=False)
    assert rpc_row["user_id"] is None
    assert rpc_row["guest_id"] is None


def test_deleted_account_jwt_rejected_after_restart(monkeypatch):
    uid = "11111111-1111-4111-8111-111111111111"
    headers = _auth_headers(uid, "ghost@test.com")
    exists = {uid: True}
    checks: list[str] = []

    async def no_games(user_id, client=None):
        return set()

    async def scrub(user_id, client=None):
        return True

    async def remove(user_id, client=None):
        exists[user_id] = False
        return True

    async def check_exists(user_id, client=None):
        checks.append(user_id)
        return exists.get(user_id, False)

    monkeypatch.setattr("storage.supabase.is_persistence_enabled", lambda: True)
    monkeypatch.setattr("storage.supabase.load_account_game_ids", no_games)
    monkeypatch.setattr("storage.supabase.forget_account_in_db", scrub)
    monkeypatch.setattr("storage.supabase.delete_auth_user", remove)
    monkeypatch.setattr("storage.supabase.auth_user_exists", check_exists, raising=False)

    res = client.delete("/api/account", headers=headers)
    assert res.status_code == 200
    assert client.get("/api/games/mine", headers=headers).status_code == 401

    # Simulate Cloud Run restart / scale-to-zero losing in-memory revocation and active caches.
    clear_account_auth_caches()
    checks.clear()

    after_restart = client.get("/api/games/mine", headers=headers)
    assert after_restart.status_code == 401
    assert "deleted" in after_restart.json()["detail"].lower()
    assert checks == [uid]
    assert uid in DELETED_USER_IDS

    # Cached locally now: second request is refused without another Auth lookup.
    assert client.get("/api/games/mine", headers=headers).status_code == 401
    assert checks == [uid]


def test_active_account_existence_check_is_cached(monkeypatch):
    uid = "22222222-2222-4222-8222-222222222222"
    headers = _auth_headers(uid, "active@test.com")
    checks: list[str] = []

    async def check_exists(user_id, client=None):
        checks.append(user_id)
        return True

    monkeypatch.setattr("storage.supabase.is_persistence_enabled", lambda: True)
    monkeypatch.setattr("storage.supabase.auth_user_exists", check_exists, raising=False)

    assert client.get("/api/games/mine", headers=headers).status_code == 200
    assert client.get("/api/games/mine", headers=headers).status_code == 200
    assert checks == [uid]


def test_deleted_account_check_fails_closed_when_auth_unavailable(monkeypatch):
    from storage.supabase import SupabaseUnavailable

    uid = "33333333-3333-4333-8333-333333333333"
    headers = _auth_headers(uid, "blip@test.com")

    async def unavailable(user_id, client=None):
        raise SupabaseUnavailable("auth down")

    monkeypatch.setattr("storage.supabase.is_persistence_enabled", lambda: True)
    monkeypatch.setattr("storage.supabase.auth_user_exists", unavailable, raising=False)

    res = client.get("/api/games/mine", headers=headers)
    assert res.status_code == 503


def test_auth_user_exists_maps_http_status_codes(monkeypatch):
    import httpx
    from storage import supabase, supabase_accounts
    from storage.supabase import SupabaseUnavailable

    uid = "44444444-4444-4444-8444-444444444444"
    monkeypatch.setattr(supabase_accounts, "is_persistence_enabled", lambda: True)
    monkeypatch.setattr(
        supabase_accounts, "get_supabase_url", lambda: "https://example.supabase.co"
    )

    for code, expected in ((200, True), (404, False)):

        async def fake_http(method, url, headers, *, json_payload=None, client=None, _c=code):
            assert method == "get"
            assert url == f"https://example.supabase.co/auth/v1/admin/users/{uid}"
            return httpx.Response(_c, json={"id": uid} if _c == 200 else {"msg": "not found"})

        monkeypatch.setattr(supabase_accounts, "_execute_http", fake_http)
        assert asyncio.run(supabase.auth_user_exists(uid)) is expected

    async def fake_500(method, url, headers, *, json_payload=None, client=None):
        return httpx.Response(500, text="boom")

    monkeypatch.setattr(supabase_accounts, "_execute_http", fake_500)
    with pytest.raises(SupabaseUnavailable):
        asyncio.run(supabase.auth_user_exists(uid))
