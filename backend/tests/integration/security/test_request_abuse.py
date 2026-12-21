"""Requests that try to get around a limit or a check: parallel guesses, oversize bodies,
outsiders writing to a private match, and match ids that collide."""

import asyncio
import uuid

import httpx
import pytest
from api.match_ids import new_match_id
from fastapi.testclient import TestClient
from main import app
from security.auth_rate_limit import MAX_AUTH_ATTEMPTS, reset_auth_rate_limits
from security.client_errors import MAX_CLIENT_ERROR_BODY_BYTES, reset_client_error_limits
from storage import supabase
from storage.store import GAMES
from tests.integration.api.helpers import _auth_headers, direct_edit, make_auth_headers

client = TestClient(app)


@pytest.fixture(autouse=True)
def _reset_limits():
    reset_auth_rate_limits()
    reset_client_error_limits()
    yield
    reset_auth_rate_limits()
    reset_client_error_limits()


@pytest.fixture
def anyio_backend():
    return "asyncio"


def _client() -> httpx.AsyncClient:
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test")


@pytest.mark.anyio
async def test_parallel_password_guesses_stop_at_the_limit(monkeypatch):
    calls = []

    async def wrong_password(identifier, password):
        calls.append(password)
        await asyncio.sleep(0.01)

    monkeypatch.setattr(supabase, "sign_in_with_identifier", wrong_password)
    async with _client() as http:
        results = await asyncio.gather(
            *[
                http.post("/api/account/login", json={"identifier": "bob", "password": str(i)})
                for i in range(MAX_AUTH_ATTEMPTS * 3)
            ]
        )

    assert len(calls) == MAX_AUTH_ATTEMPTS
    assert sorted({r.status_code for r in results}) == [401, 429]


def test_an_outage_does_not_use_up_login_attempts(monkeypatch):
    async def down(identifier, password):
        raise supabase.SupabaseUnavailable("down")

    monkeypatch.setattr(supabase, "sign_in_with_identifier", down)
    body = {"identifier": "bob", "password": "x"}
    codes = {
        client.post("/api/account/login", json=body).status_code
        for _ in range(MAX_AUTH_ATTEMPTS + 2)
    }
    assert codes == {503}


def _private_match_with_admin_entry() -> str:
    res = client.post(
        "/api/games",
        json={
            "name": "Private",
            "creator_power": "FRANCE",
            "is_private": True,
            "passcode": "sekrit",
        },
        headers=_auth_headers(),
    )
    game_id = res.json()["game_id"]
    assert direct_edit(game_id, _auth_headers(), remove=["GER_A_BER"]).status_code == 200
    return game_id


def test_outsider_cannot_write_to_a_private_match_admin_log():
    game_id = _private_match_with_admin_entry()
    url = f"/api/admin/acknowledge?game_id={game_id}"
    outsider = make_auth_headers("mallory", "m@test.com")

    refused = client.post(url, json={}, headers=outsider)
    assert refused.status_code == 403
    assert "mallory" not in GAMES[game_id].admin_log[-1].acknowledged_by

    watching = client.post(url, json={}, headers={**outsider, "X-Passcode": "sekrit"})
    assert watching.status_code == 200


def test_board_edit_log_is_written_by_the_server():
    game_id = _private_match_with_admin_entry()
    res = direct_edit(
        game_id, _auth_headers(), moves={"ENG_F_LON": "NTH"}, summary_lines=["Fixed a typo."]
    )
    assert res.status_code == 200
    assert res.json()["admin_log"][-1]["summary_lines"] == [
        "[ADMIN OVERRIDE] Relocated England Fleet from London to North Sea."
    ]


@pytest.mark.anyio
async def test_oversize_chunked_error_report_stops_being_read():
    sent = []

    async def chunks():
        for _ in range(1000):
            sent.append(1)
            yield b"x" * 1024

    async with _client() as http:
        res = await http.post("/api/client-errors", content=chunks())

    assert res.status_code == 413
    assert len(sent) <= MAX_CLIENT_ERROR_BODY_BYTES // 1024 + 1


def test_new_match_id_skips_one_already_in_use(monkeypatch):
    taken = uuid.UUID("aaaaaaaaaa" + "0" * 22)
    fresh = uuid.UUID("bbbbbbbbbb" + "0" * 22)
    ids = iter([taken, fresh])
    monkeypatch.setitem(GAMES, "mp_aaaaaaaaaa", object())
    monkeypatch.setattr("api.match_ids.uuid.uuid4", lambda: next(ids))
    assert new_match_id() == "mp_bbbbbbbbbb"
