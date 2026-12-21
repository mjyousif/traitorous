"""Turn-email settings and the unsubscribe link (#494). Without Supabase they live in memory."""

import uuid

from fastapi.testclient import TestClient
from main import app
from storage import notifications
from tests.integration.api.helpers import make_auth_headers

client = TestClient(app)


def _account():
    return str(uuid.uuid4())


def test_emails_are_on_until_the_player_turns_them_off():
    uid = _account()
    headers = make_auth_headers(uid, "p@example.com")

    res = client.get("/api/notifications/settings", headers=headers)
    assert res.status_code == 200
    assert res.json() == {"email_on_adjudication": True, "delivery_enabled": False}

    res = client.put(
        "/api/notifications/settings", json={"email_on_adjudication": False}, headers=headers
    )
    assert res.status_code == 200
    assert (
        client.get("/api/notifications/settings", headers=headers).json()["email_on_adjudication"]
        is False
    )


def test_signed_out_callers_cannot_read_or_change_settings():
    assert client.get("/api/notifications/settings").status_code == 401
    res = client.put("/api/notifications/settings", json={"email_on_adjudication": False})
    assert res.status_code == 401


def test_with_supabase_only_a_real_account_has_a_setting(monkeypatch):
    monkeypatch.setattr("api.notifications.is_persistence_enabled", lambda: True)
    guest = make_auth_headers("guest_abc", "g@example.com")
    assert client.get("/api/notifications/settings", headers=guest).status_code == 401
    res = client.put(
        "/api/notifications/settings", json={"email_on_adjudication": False}, headers=guest
    )
    assert res.status_code == 401


def test_one_player_cannot_change_another_players_setting():
    alice, bob = _account(), _account()
    alice_headers = make_auth_headers(alice, "a@example.com")
    bob_headers = make_auth_headers(bob, "b@example.com")
    client.get("/api/notifications/settings", headers=bob_headers)

    client.put(
        "/api/notifications/settings",
        json={"email_on_adjudication": False, "user_id": bob},
        headers=alice_headers,
    )

    bob_setting = client.get("/api/notifications/settings", headers=bob_headers).json()
    assert bob_setting["email_on_adjudication"] is True


def test_opening_the_link_asks_before_it_unsubscribes():
    uid = _account()
    headers = make_auth_headers(uid, "p@example.com")
    client.get("/api/notifications/settings", headers=headers)
    token = notifications._LOCAL_SETTINGS[uid][1]

    page = client.get(f"/api/notifications/unsubscribe/{token}")
    assert page.status_code == 200
    assert 'method="post"' in page.text
    assert (
        client.get("/api/notifications/settings", headers=headers).json()["email_on_adjudication"]
        is True
    )

    done = client.post(f"/api/notifications/unsubscribe/{token}")
    assert done.status_code == 200
    assert "Turn emails stopped" in done.text
    assert (
        client.get("/api/notifications/settings", headers=headers).json()["email_on_adjudication"]
        is False
    )


def test_an_unknown_or_malformed_token_is_not_found():
    assert client.post(f"/api/notifications/unsubscribe/{uuid.uuid4()}").status_code == 404
    assert client.get("/api/notifications/unsubscribe/not-a-token").status_code == 404
    assert client.post("/api/notifications/unsubscribe/not-a-token").status_code == 404
