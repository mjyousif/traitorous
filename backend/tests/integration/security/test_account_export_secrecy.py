"""The data export (#693) holds only what its player could already see. Alice (France) exports
while Bob (Germany) and Carol (England) have private press, an anonymous message, and an order
for the turn being played: none of it, and neither of their accounts, may reach her file."""

import json

import pytest
from api.press import _recent_posts
from security.auth_rate_limit import ACCOUNT_EXPORT_LIMITER
from tests.integration.security.helpers import ALICE_ID, BOB_ID, alice_headers, bob_headers, client
from tests.integration.security.test_press_secrecy import (
    CAROL_ID,
    carol_headers,
    send,
    three_player_match,
)


@pytest.fixture(autouse=True)
def fresh_limits():
    _recent_posts.clear()
    ACCOUNT_EXPORT_LIMITER.reset()
    yield
    ACCOUNT_EXPORT_LIMITER.reset()


def _export(headers) -> dict:
    ACCOUNT_EXPORT_LIMITER.reset()
    res = client.get("/api/account/export", headers=headers)
    assert res.status_code == 200, res.text
    return res.json()


def test_an_export_never_holds_another_players_secrets():
    gid = three_player_match()
    assert send(gid, alice_headers(), "FRANCE", "alice to everyone").status_code == 200
    assert send(gid, bob_headers(), "GERMANY", "bob to alice", ["FRANCE"]).status_code == 200
    assert send(gid, bob_headers(), "GERMANY", "bob to carol only", ["ENGLAND"]).status_code == 200
    assert send(gid, bob_headers(), "GERMANY", "who wrote this", anonymous=True).status_code == 200
    bob_order = {
        "unit_id": "GER_A_MUN",
        "power": "GERMANY",
        "unit_type": "A",
        "origin": "MUN",
        "order_type": "MOVE",
        "target": "SIL",
        "is_explicit": True,
    }
    res = client.post(f"/api/order?game_id={gid}", json={"order": bob_order}, headers=bob_headers())
    assert res.status_code == 200, res.text

    export = _export(alice_headers())
    text = json.dumps(export)
    for secret in (BOB_ID, CAROL_ID, "bob@test.com", "carol@test.com", "bob to carol only", "SIL"):
        assert secret not in text, secret

    game = next(g for g in export["games"] if g["game_id"] == gid)
    assert [s["power"] for s in game["seats"]] == ["FRANCE"]
    press = {m["body"]: m for m in game["seats"][0]["press"]}
    assert set(press) == {"alice to everyone", "bob to alice", "who wrote this"}
    assert press["bob to alice"]["sender"] == "GERMANY"
    # An anonymous author stays hidden, exactly as in the app.
    assert press["who wrote this"]["sender"] is None
    # Unresolved orders are the turn being played: none leave, not even Alice's own.
    assert game["seats"][0]["orders"] == []


def test_each_player_exports_only_their_own_seat_and_press():
    gid = three_player_match()
    assert send(gid, bob_headers(), "GERMANY", "bob to carol only", ["ENGLAND"]).status_code == 200
    assert send(gid, alice_headers(), "FRANCE", "alice to bob", ["GERMANY"]).status_code == 200

    carol = next(g for g in _export(carol_headers())["games"] if g["game_id"] == gid)
    assert [s["power"] for s in carol["seats"]] == ["ENGLAND"]
    assert [m["body"] for m in carol["seats"][0]["press"]] == ["bob to carol only"]
    assert carol["is_host"] is False

    bob_text = json.dumps(_export(bob_headers()))
    assert ALICE_ID not in bob_text and "alice@test.com" not in bob_text
    assert CAROL_ID not in bob_text
