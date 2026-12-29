"""Adversary, secrecy, and lifecycle tests for host participant moderation (kick, ban, unban)."""

import os

import pytest
from fastapi.testclient import TestClient
from main import app
from storage.store import GAME_SUMMARIES, GAMES, PRIVATE_SANDBOXES

client = TestClient(app)
pytestmark = pytest.mark.usefixtures("forget_games_made_by_test")

HOST_ID = "00000000-0000-0000-0000-00000000a11c"
BOB_ID = "00000000-0000-0000-0000-000000000b0b"
CAROL_ID = "00000000-0000-0000-0000-0000000ca201"
OUTSIDER_ID = "00000000-0000-0000-0000-000000000d0d"


def _h(user_id: str, email: str) -> dict[str, str]:
    from tests.auth_helpers import auth_headers

    return auth_headers(user_id, email, secret=os.getenv("SUPABASE_JWT_SECRET", "k" * 32))


def _create_match(*, passcode: str | None = None) -> str:
    payload: dict = {
        "name": "Moderation Match",
        "creator_power": "FRANCE",
        "user_id": HOST_ID,
        "display_name": "Host",
        "is_private": bool(passcode),
    }
    if passcode:
        payload["passcode"] = passcode
    res = client.post("/api/games", json=payload, headers=_h(HOST_ID, "host@test.com"))
    assert res.status_code == 200, res.text
    gid = res.json()["game_id"]

    for uid, power, name in (
        (BOB_ID, "GERMANY", "Bob"),
        (CAROL_ID, "ENGLAND", "Carol"),
    ):
        join_body: dict = {"power": power, "user_id": uid, "display_name": name}
        if passcode:
            join_body["passcode"] = passcode
        jr = client.post(
            f"/api/games/{gid}/join",
            json=join_body,
            headers=_h(uid, f"{name.lower()}@test.com"),
        )
        assert jr.status_code == 200, jr.text
    return gid


def test_retired_endpoints_return_404():
    gid = _create_match()
    assert (
        client.post(
            f"/api/games/{gid}/remove-player",
            json={"power": "GERMANY"},
            headers=_h(HOST_ID, "host@test.com"),
        ).status_code
        == 404
    )
    assert (
        client.post(
            f"/api/games/{gid}/lift-surrender-ban",
            json={"user_id": BOB_ID},
            headers=_h(HOST_ID, "host@test.com"),
        ).status_code
        == 404
    )


def test_non_host_cannot_moderate_and_host_cannot_self_kick_or_ban():
    gid = _create_match()
    bob_h = _h(BOB_ID, "bob@test.com")
    outsider_h = _h(OUTSIDER_ID, "outsider@test.com")
    host_h = _h(HOST_ID, "host@test.com")

    for hdrs in (bob_h, outsider_h):
        assert client.get(f"/api/games/{gid}/bans", headers=hdrs).status_code == 403
        assert (
            client.post(
                f"/api/games/{gid}/kick", json={"power": "ENGLAND"}, headers=hdrs
            ).status_code
            == 403
        )
        assert (
            client.post(
                f"/api/games/{gid}/ban", json={"power": "ENGLAND"}, headers=hdrs
            ).status_code
            == 403
        )
        assert (
            client.post(
                f"/api/games/{gid}/unban", json={"target_user_id": CAROL_ID}, headers=hdrs
            ).status_code
            == 403
        )

    assert (
        client.post(f"/api/games/{gid}/kick", json={"power": "FRANCE"}, headers=host_h).status_code
        == 400
    )
    assert (
        client.post(f"/api/games/{gid}/ban", json={"power": "FRANCE"}, headers=host_h).status_code
        == 400
    )


def test_mid_match_kick_puts_power_in_civil_disorder_evicts_sandbox_and_allows_rejoin():
    gid = _create_match()
    host_h = _h(HOST_ID, "host@test.com")
    bob_h = _h(BOB_ID, "bob@test.com")
    carol_h = _h(CAROL_ID, "carol@test.com")

    # Carol submits a secret order and opens an ephemeral Hypothetical Mode copy.
    assert (
        client.post(
            f"/api/order?game_id={gid}",
            json={
                "order": {
                    "unit_id": "ENG_F_LON",
                    "power": "ENGLAND",
                    "unit_type": "F",
                    "origin": "LON",
                    "order_type": "MOVE",
                    "target": "NTH",
                    "is_explicit": True,
                }
            },
            headers=carol_h,
        ).status_code
        == 200
    )
    sbx = client.post(
        f"/api/sandbox/enter?game_id={gid}",
        json={"power": "ENGLAND"},
        headers=carol_h,
    )
    assert sbx.status_code == 200
    sbx_id = sbx.json()["game_id"]
    assert sbx_id in PRIVATE_SANDBOXES

    # Host kicks Carol (ENGLAND). Response must still mask Bob's orders (fog of war).
    assert (
        client.post(
            f"/api/order?game_id={gid}",
            json={
                "order": {
                    "unit_id": "GER_A_BER",
                    "power": "GERMANY",
                    "unit_type": "A",
                    "origin": "BER",
                    "order_type": "MOVE",
                    "target": "KIE",
                    "is_explicit": True,
                }
            },
            headers=bob_h,
        ).status_code
        == 200
    )

    kicked = client.post(
        f"/api/games/{gid}/kick",
        json={"power": "ENGLAND"},
        headers=host_h,
    )
    assert kicked.status_code == 200, kicked.text
    body = kicked.json()
    assert "ENGLAND" not in body["summary"]["participants"]
    assert "ENGLAND" in body["state"]["surrendered_powers"]
    assert sbx_id not in PRIVATE_SANDBOXES
    # Fog of war: Host (FRANCE) must not see Bob's secret move BER -> KIE.
    assert body["state"]["orders"]["GER_A_BER"]["order_type"] == "HOLD"
    assert any("Kicked ENGLAND" in line for e in GAMES[gid].admin_log for line in e.summary_lines)

    # Kicked player is not banned and can reclaim their seat.
    rejoin = client.post(
        f"/api/games/{gid}/join",
        json={"power": "ENGLAND", "user_id": CAROL_ID, "display_name": "Carol"},
        headers=carol_h,
    )
    assert rejoin.status_code == 200
    assert "ENGLAND" in GAME_SUMMARIES[gid].participants
    assert "ENGLAND" not in GAMES[gid].surrendered_powers


def test_mid_match_ban_blocks_rejoin_revokes_private_passcode_bypass_and_unban_restores():
    gid = _create_match(passcode="secret42")
    host_h = _h(HOST_ID, "host@test.com")
    bob_h = _h(BOB_ID, "bob@test.com")
    carol_h = _h(CAROL_ID, "carol@test.com")

    banned = client.post(
        f"/api/games/{gid}/ban",
        json={"power": "ENGLAND"},
        headers=host_h,
    )
    assert banned.status_code == 200, banned.text
    assert "ENGLAND" not in GAME_SUMMARIES[gid].participants
    assert "ENGLAND" in GAMES[gid].surrendered_powers

    # Host can see Carol in GET /bans, while Bob and Carol cannot access /bans or see other bans.
    bans_res = client.get(f"/api/games/{gid}/bans", headers=host_h)
    assert bans_res.status_code == 200
    bans_list = bans_res.json()["bans"]
    assert len(bans_list) == 1
    assert bans_list[0]["user_id"] == CAROL_ID
    assert bans_list[0]["reason"] == "host_ban"

    # Summary scrubbing: viewer_banned is True only for Carol; bans list is always [].
    bob_view = client.get(f"/api/game?game_id={gid}", headers=bob_h).json()
    assert bob_view["summary"]["bans"] == []
    assert bob_view["summary"]["viewer_banned"] is False
    assert CAROL_ID not in str(bob_view["summary"])

    # Private match access is completely revoked for host-banned player, even with the passcode.
    assert client.get(f"/api/game?game_id={gid}", headers=carol_h).status_code == 403
    assert (
        client.get(
            f"/api/game?game_id={gid}",
            headers={**carol_h, "X-Passcode": "secret42"},
        ).status_code
        == 403
    )
    assert client.get(f"/api/games/{gid}", headers=carol_h).status_code == 403
    assert (
        client.post(
            f"/api/games/{gid}/unlock",
            headers={**carol_h, "X-Passcode": "secret42"},
        ).status_code
        == 403
    )

    assert (
        client.post(
            f"/api/games/{gid}/join",
            json={"power": "ENGLAND", "user_id": CAROL_ID, "passcode": "secret42"},
            headers=carol_h,
        ).status_code
        == 403
    )

    # Host unbans Carol -> Carol can rejoin.
    unbanned = client.post(
        f"/api/games/{gid}/unban",
        json={"target_user_id": CAROL_ID},
        headers=host_h,
    )
    assert unbanned.status_code == 200
    assert client.get(f"/api/games/{gid}/bans", headers=host_h).json()["bans"] == []
    assert (
        client.post(
            f"/api/games/{gid}/join",
            json={"power": "ENGLAND", "user_id": CAROL_ID, "passcode": "secret42"},
            headers=carol_h,
        ).status_code
        == 200
    )


def test_single_ban_record_reused_across_surrender_unban_and_host_ban():
    gid = _create_match()
    host_h = _h(HOST_ID, "host@test.com")
    carol_h = _h(CAROL_ID, "carol@test.com")

    # 1. Carol surrenders -> 1 ban record (reason=surrender).
    assert (
        client.post(
            f"/api/games/{gid}/surrender",
            json={"power": "ENGLAND", "user_id": CAROL_ID},
            headers=carol_h,
        ).status_code
        == 200
    )
    assert len(GAME_SUMMARIES[gid].bans) == 1
    assert GAME_SUMMARIES[gid].bans[0].reason == "surrender"
    assert GAME_SUMMARIES[gid].bans[0].lifted_at is None

    # 2. Host unbans Carol -> same record updated with lifted_at.
    assert (
        client.post(
            f"/api/games/{gid}/unban",
            json={"target_user_id": CAROL_ID},
            headers=host_h,
        ).status_code
        == 200
    )
    assert len(GAME_SUMMARIES[gid].bans) == 1
    assert GAME_SUMMARIES[gid].bans[0].lifted_at is not None

    # 3. Carol rejoins, then host bans Carol -> still 1 record, now reason=host_ban, lifted_at=None.
    assert (
        client.post(
            f"/api/games/{gid}/join",
            json={"power": "ENGLAND", "user_id": CAROL_ID},
            headers=carol_h,
        ).status_code
        == 200
    )
    assert (
        client.post(
            f"/api/games/{gid}/ban",
            json={"power": "ENGLAND"},
            headers=host_h,
        ).status_code
        == 200
    )
    assert len(GAME_SUMMARIES[gid].bans) == 1
    assert GAME_SUMMARIES[gid].bans[0].reason == "host_ban"
    assert GAME_SUMMARIES[gid].bans[0].lifted_at is None


def test_surrendered_player_keeps_private_match_http_access():
    gid = _create_match(passcode="secret42")
    carol_h = _h(CAROL_ID, "carol@test.com")
    assert (
        client.post(
            f"/api/games/{gid}/surrender",
            json={"power": "ENGLAND", "user_id": CAROL_ID},
            headers=carol_h,
        ).status_code
        == 200
    )
    assert client.get(f"/api/game?game_id={gid}", headers=carol_h).status_code == 200
    assert client.get(f"/api/games/{gid}", headers=carol_h).status_code == 200


def test_surrendered_then_host_banned_player_cannot_see_private_match_in_profiles():
    from services.profile_service import build_shared_games

    gid = _create_match(passcode="secret42")
    host_h = _h(HOST_ID, "host@test.com")
    carol_h = _h(CAROL_ID, "carol@test.com")

    assert (
        client.post(
            f"/api/games/{gid}/surrender",
            json={"power": "ENGLAND", "user_id": CAROL_ID},
            headers=carol_h,
        ).status_code
        == 200
    )
    assert (
        client.post(
            f"/api/games/{gid}/ban",
            json={"target_user_id": CAROL_ID},
            headers=host_h,
        ).status_code
        == 200
    )

    # Mark completed so historical_games would normally list it too.
    GAME_SUMMARIES[gid].status = "completed"
    GAME_SUMMARIES[gid].winner = "AUSTRIA"

    assert all(e.game_id != gid for e in build_shared_games(CAROL_ID, HOST_ID, GAME_SUMMARIES))
    res = client.get(f"/api/users/{HOST_ID}/games", headers=carol_h)
    assert res.status_code == 200
    body = res.json()
    assert all(e["game_id"] != gid for e in body["shared_games"])
    assert all(e["game_id"] != gid for e in body["historical_games"]["items"])
