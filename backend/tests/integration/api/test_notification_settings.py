"""Turn-email settings and the unsubscribe link (#494). Without Supabase they live in memory."""

import uuid

from fastapi.testclient import TestClient
from main import app
from storage import notifications
from tests.integration.api.helpers import make_auth_headers

client = TestClient(app)


def _account():
    return str(uuid.uuid4())


def test_emails_are_on_and_push_off_until_the_player_changes_them():
    uid = _account()
    headers = make_auth_headers(uid, "p@example.com")

    res = client.get("/api/notifications/settings", headers=headers)
    assert res.status_code == 200
    assert res.json() == {
        "email_on_adjudication": True,
        "push_on_adjudication": False,
        "timezone": None,
        "delivery_enabled": False,
    }

    # Updating one switch preserves the others.
    res = client.put(
        "/api/notifications/settings", json={"email_on_adjudication": False}, headers=headers
    )
    assert res.status_code == 200
    assert res.json() == {
        "email_on_adjudication": False,
        "push_on_adjudication": False,
        "timezone": None,
        "delivery_enabled": False,
    }

    res = client.put(
        "/api/notifications/settings", json={"push_on_adjudication": True}, headers=headers
    )
    assert res.status_code == 200
    assert res.json() == {
        "email_on_adjudication": False,
        "push_on_adjudication": True,
        "timezone": None,
        "delivery_enabled": False,
    }
    assert client.get("/api/notifications/settings", headers=headers).json() == {
        "email_on_adjudication": False,
        "push_on_adjudication": True,
        "timezone": None,
        "delivery_enabled": False,
    }


def test_updating_settings_requires_at_least_one_field():
    headers = make_auth_headers(_account(), "p@example.com")
    assert client.put("/api/notifications/settings", json={}, headers=headers).status_code == 422


def test_timezone_can_be_set_validated_preserved_and_cleared():
    uid = _account()
    headers = make_auth_headers(uid, "p@example.com")

    bad = client.put(
        "/api/notifications/settings", json={"timezone": "Not/A_Real_Zone"}, headers=headers
    )
    assert bad.status_code == 422

    saved = client.put(
        "/api/notifications/settings", json={"timezone": "America/Los_Angeles"}, headers=headers
    )
    assert saved.status_code == 200
    assert saved.json()["timezone"] == "America/Los_Angeles"

    # Toggling email preserves timezone.
    toggled = client.put(
        "/api/notifications/settings", json={"email_on_adjudication": False}, headers=headers
    )
    assert toggled.status_code == 200
    assert toggled.json()["timezone"] == "America/Los_Angeles"

    # Sending null explicitly clears timezone back to UTC.
    cleared = client.put("/api/notifications/settings", json={"timezone": None}, headers=headers)
    assert cleared.status_code == 200
    assert cleared.json()["timezone"] is None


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


def test_one_player_cannot_read_or_change_another_players_setting():
    alice, bob = _account(), _account()
    alice_headers = make_auth_headers(alice, "a@example.com")
    bob_headers = make_auth_headers(bob, "b@example.com")
    client.put(
        "/api/notifications/settings",
        json={"email_on_adjudication": False, "push_on_adjudication": True},
        headers=bob_headers,
    )

    # Alice trying to read Bob's settings via query param still gets her own defaults.
    alice_read = client.get(f"/api/notifications/settings?user_id={bob}", headers=alice_headers)
    assert alice_read.status_code == 200
    assert alice_read.json() == {
        "email_on_adjudication": True,
        "push_on_adjudication": False,
        "timezone": None,
        "delivery_enabled": False,
    }

    # Alice trying to change Bob's settings via body user_id leaves Bob untouched.
    client.put(
        "/api/notifications/settings",
        json={"email_on_adjudication": True, "push_on_adjudication": False, "user_id": bob},
        headers=alice_headers,
    )

    bob_setting = client.get("/api/notifications/settings", headers=bob_headers).json()
    assert bob_setting["email_on_adjudication"] is False
    assert bob_setting["push_on_adjudication"] is True


def test_opening_the_link_asks_before_it_unsubscribes():
    uid = _account()
    headers = make_auth_headers(uid, "p@example.com")
    client.put(
        "/api/notifications/settings",
        json={"push_on_adjudication": True, "timezone": "Europe/London"},
        headers=headers,
    )
    token = notifications._LOCAL_SETTINGS[uid].unsubscribe_token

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
    after = client.get("/api/notifications/settings", headers=headers).json()
    assert after["email_on_adjudication"] is False
    assert after["push_on_adjudication"] is True
    assert after["timezone"] == "Europe/London"


def test_an_unknown_or_malformed_token_is_not_found():
    assert client.post(f"/api/notifications/unsubscribe/{uuid.uuid4()}").status_code == 404
    assert client.get("/api/notifications/unsubscribe/not-a-token").status_code == 404
    assert client.post("/api/notifications/unsubscribe/not-a-token").status_code == 404
