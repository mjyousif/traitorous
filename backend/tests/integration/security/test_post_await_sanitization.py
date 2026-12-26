"""Adversarial tests for post-await response sanitization and orphaned saved sandbox access."""

import pytest
from domain.game_state import MultiplayerGameSummary
from domain.ids import DELETED_ACCOUNT_ID
from domain.orders import Order, OrderType
from security.auth import AuthUser
from security.secrecy import caller_owns_saved_sandbox
from storage.store import GAME_SUMMARIES, GAMES
from tests.integration.security.helpers import (
    ALICE_ID,
    BOB_ID,
    alice_headers,
    auth_headers,
    client,
    secret_plan_match,
)

CAROL_ID = "00000000-0000-0000-0000-00000000c401"
DAVE_ID = "00000000-0000-0000-0000-00000000d401"

pytestmark = pytest.mark.usefixtures("forget_games_made_by_test")


def _inject_secret_order(gid: str, power: str, unit_id: str, origin: str, target: str) -> None:
    game = GAMES[gid]
    unit = next(u for u in game.units if u.id == unit_id)
    game.orders[unit_id] = Order(
        unit_id=unit_id,
        power=power,
        unit_type=unit.unit_type,
        origin=origin,
        order_type=OrderType.MOVE,
        target=target,
        is_explicit=True,
    )


def test_rollback_masks_rival_order_submitted_during_publish_await(monkeypatch):
    import api.admin as admin_api

    gid = secret_plan_match(private=False)
    assert client.post(f"/api/adjudicate?game_id={gid}", headers=alice_headers()).status_code == 200

    orig_publish = admin_api.publish_game_state

    async def publish_with_concurrent_order(game, *args, **kwargs):
        await orig_publish(game, *args, **kwargs)
        _inject_secret_order(gid, "GERMANY", "GER_A_BER", "BER", "SIL")

    monkeypatch.setattr(admin_api, "publish_game_state", publish_with_concurrent_order)

    res = client.post(
        f"/api/admin/rollback?game_id={gid}",
        json={"snapshot_index": 0},
        headers=alice_headers(),
    )
    assert res.status_code == 200, res.text
    ger_order = res.json()["orders"]["GER_A_BER"]
    assert ger_order["order_type"] == "HOLD"
    assert ger_order["target"] is None


def test_load_scenario_masks_rival_order_submitted_during_publish_await(monkeypatch):
    import api.sandbox as sandbox_api

    gid = secret_plan_match(private=False)
    orig_publish = sandbox_api.publish_game_state

    async def publish_with_concurrent_order(game, *args, **kwargs):
        await orig_publish(game, *args, **kwargs)
        _inject_secret_order(gid, "GERMANY", "GER_A_BER", "BER", "SIL")

    monkeypatch.setattr(sandbox_api, "publish_game_state", publish_with_concurrent_order)

    res = client.post(
        f"/api/scenario?game_id={gid}",
        json={"scenario_id": "standard_1901"},
        headers=alice_headers(),
    )
    assert res.status_code == 200, res.text
    ger_order = res.json()["orders"]["GER_A_BER"]
    assert ger_order["order_type"] == "HOLD"
    assert ger_order["target"] is None


def test_join_masks_new_holders_order_if_caller_kicked_during_publish_await(monkeypatch):
    import api.seat_helpers as seat_helpers

    gid = secret_plan_match(private=False)
    orig_publish = seat_helpers.publish_game_state

    async def publish_with_kick_and_reclaim(game, *args, **kwargs):
        await orig_publish(game, *args, **kwargs)
        summary = GAME_SUMMARIES[gid]
        part = summary.participants.get("AUSTRIA")
        if part and part.user_id == CAROL_ID:
            part.user_id = DAVE_ID
            _inject_secret_order(gid, "AUSTRIA", "AUS_A_VIE", "VIE", "GAL")

    monkeypatch.setattr(seat_helpers, "publish_game_state", publish_with_kick_and_reclaim)

    res = client.post(
        f"/api/games/{gid}/join",
        json={"power": "AUSTRIA", "user_id": CAROL_ID},
        headers=auth_headers(CAROL_ID, "carol@test.com"),
    )
    assert res.status_code == 200, res.text
    aus_order = res.json()["state"]["orders"]["AUS_A_VIE"]
    assert aus_order["order_type"] == "HOLD"
    assert aus_order["target"] is None


def test_send_press_rejects_if_sender_removed_during_moderation(monkeypatch):
    import api.press as press_api
    from storage.press import GAME_PRESS

    gid = secret_plan_match(private=False)
    GAME_PRESS.pop(gid, None)

    async def moderate_with_kick(_body: str) -> None:
        GAME_SUMMARIES[gid].participants.pop("FRANCE", None)

    monkeypatch.setattr(press_api, "moderate_message", moderate_with_kick)
    res = client.post(
        f"/api/press?game_id={gid}",
        json={"power": "FRANCE", "body": "Hello"},
        headers=alice_headers(),
    )
    assert res.status_code == 403
    assert GAME_PRESS.get(gid, []) == []


def test_join_rejects_if_host_bans_during_profile_preload(monkeypatch):
    import api.seat_helpers as seat_helpers
    from domain.game_state import GameBan

    gid = secret_plan_match(private=False)
    orig_ensure = seat_helpers.ensure_profile_loaded

    async def ensure_with_concurrent_ban(user_id: str | None) -> None:
        await orig_ensure(user_id)
        if user_id == CAROL_ID:
            GAME_SUMMARIES[gid].bans.append(
                GameBan(
                    user_id=CAROL_ID,
                    display_name="Carol",
                    reason="host_ban",
                    banned_by=ALICE_ID,
                    banned_at="2026-01-01T00:00:00Z",
                )
            )

    monkeypatch.setattr(seat_helpers, "ensure_profile_loaded", ensure_with_concurrent_ban)
    res = client.post(
        f"/api/games/{gid}/join",
        json={"power": "AUSTRIA", "user_id": CAROL_ID},
        headers=auth_headers(CAROL_ID, "carol@test.com"),
    )
    assert res.status_code == 403
    assert "AUSTRIA" not in GAME_SUMMARIES[gid].participants


@pytest.mark.parametrize("creator_id", [None, "", "   ", DELETED_ACCOUNT_ID, "guest"])
def test_saved_sandbox_fails_closed_for_non_uuid_owner_in_hosted_mode(monkeypatch, creator_id):
    monkeypatch.setenv("ENVIRONMENT", "production")
    summary = MultiplayerGameSummary(
        game_id="saved_orphan",
        name="Orphan",
        map_id="europe_1901",
        status="active",
        creator_id=creator_id,
        is_sandbox=True,
        created_at="2026-01-01T00:00:00Z",
    )
    assert caller_owns_saved_sandbox(summary, None) is False
    assert caller_owns_saved_sandbox(summary, AuthUser(user_id=BOB_ID)) is False


def test_saved_sandbox_in_local_dev_allows_real_guest_only(monkeypatch):
    monkeypatch.setenv("ENVIRONMENT", "test")
    base = {
        "game_id": "saved_local",
        "name": "Local",
        "map_id": "europe_1901",
        "status": "active",
        "is_sandbox": True,
        "created_at": "2026-01-01T00:00:00Z",
    }
    guest_summary = MultiplayerGameSummary(**base, creator_id="guest")
    assert caller_owns_saved_sandbox(guest_summary, None) is True
    assert caller_owns_saved_sandbox(guest_summary, AuthUser(user_id=BOB_ID)) is True

    for empty_or_deleted in (None, "", "   ", DELETED_ACCOUNT_ID):
        s = MultiplayerGameSummary(**base, creator_id=empty_or_deleted)
        assert caller_owns_saved_sandbox(s, None) is False
        assert caller_owns_saved_sandbox(s, AuthUser(user_id=ALICE_ID)) is False

    owned = MultiplayerGameSummary(**base, creator_id=ALICE_ID)
    assert caller_owns_saved_sandbox(owned, AuthUser(user_id=ALICE_ID)) is True
    assert caller_owns_saved_sandbox(owned, AuthUser(user_id=BOB_ID)) is False
    assert caller_owns_saved_sandbox(owned, None) is False


def test_read_press_rejects_if_kicked_during_press_load(monkeypatch):
    import api.press as press_api

    gid = secret_plan_match(private=False)
    orig_load = press_api.press_of

    async def load_with_kick(game_id: str, **kwargs):
        result = await orig_load(game_id, **kwargs)
        GAME_SUMMARIES[gid].participants.pop("FRANCE", None)
        return result

    monkeypatch.setattr(press_api, "press_of", load_with_kick)
    res = client.get(f"/api/press?game_id={gid}&power=FRANCE", headers=alice_headers())
    assert res.status_code == 403


def test_sandbox_exit_masks_orders_if_seat_lost_during_close(monkeypatch):
    import api.sandbox as sandbox_api
    from tests.integration.security.helpers import bob_headers

    gid = secret_plan_match(private=False)
    enter = client.post(
        f"/api/sandbox/enter?game_id={gid}",
        json={"power": "GERMANY"},
        headers=bob_headers(),
    )
    assert enter.status_code == 200, enter.text
    sbx_id = enter.json()["game_id"]

    orig_close = sandbox_api.close_private_sandbox

    async def close_with_seat_loss(sandbox):
        match = await orig_close(sandbox)
        GAME_SUMMARIES[gid].participants.pop("GERMANY", None)
        _inject_secret_order(gid, "GERMANY", "GER_A_BER", "BER", "SIL")
        return match

    monkeypatch.setattr(sandbox_api, "close_private_sandbox", close_with_seat_loss)
    res = client.post(
        f"/api/sandbox/exit?game_id={sbx_id}",
        json={"power": "GERMANY"},
        headers=bob_headers(),
    )
    assert res.status_code == 200, res.text
    ger_order = res.json()["orders"]["GER_A_BER"]
    assert ger_order["order_type"] == "HOLD"
    assert ger_order["target"] is None
