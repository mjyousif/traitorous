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


def test_get_game_rechecks_access_and_deletion_after_tick_timer(monkeypatch):
    from domain.game_state import GameBan
    from services import turn_service
    from storage.store import evict_game

    gid = secret_plan_match(private=True)
    orig_tick = turn_service.tick_timer

    async def tick_with_ban(game):
        await orig_tick(game)
        GAME_SUMMARIES[gid].bans.append(
            GameBan(
                user_id=CAROL_ID,
                display_name="Carol",
                reason="host_ban",
                banned_by=ALICE_ID,
                banned_at="2026-01-01T00:00:00Z",
            )
        )

    monkeypatch.setattr(turn_service, "tick_timer", tick_with_ban)
    banned_res = client.get(
        f"/api/game?game_id={gid}",
        headers={**auth_headers(CAROL_ID, "carol@test.com"), "X-Passcode": "Secret1901"},
    )
    assert banned_res.status_code == 403

    async def tick_with_delete(game):
        await orig_tick(game)
        evict_game(gid)

    monkeypatch.setattr(turn_service, "tick_timer", tick_with_delete)
    deleted_res = client.get(f"/api/game?game_id={gid}", headers=alice_headers())
    assert deleted_res.status_code == 404
    assert "orders" not in deleted_res.text


def test_host_reverify_returns_404_and_does_not_resurrect_deleted_game(monkeypatch):
    import api.admin as admin_api
    from storage.store import evict_game

    gid = secret_plan_match(private=False)
    assert client.post(f"/api/adjudicate?game_id={gid}", headers=alice_headers()).status_code == 200
    orig_ensure = admin_api.ensure_history_loaded

    async def ensure_with_delete(game_id: str):
        history = await orig_ensure(game_id)
        evict_game(game_id)
        return history

    monkeypatch.setattr(admin_api, "ensure_history_loaded", ensure_with_delete)
    res = client.post(
        f"/api/admin/rollback?game_id={gid}",
        json={"snapshot_index": 0},
        headers=alice_headers(),
    )
    assert res.status_code == 404
    assert gid not in GAMES


def test_history_rechecks_access_after_loading_entries(monkeypatch):
    import api.history as history_api
    from domain.game_state import GameBan

    gid = secret_plan_match(private=True)
    orig_list = history_api.list_phase_entries

    async def list_with_ban(game_id: str):
        entries = await orig_list(game_id)
        GAME_SUMMARIES[gid].bans.append(
            GameBan(
                user_id=CAROL_ID,
                display_name="Carol",
                reason="host_ban",
                banned_by=ALICE_ID,
                banned_at="2026-01-01T00:00:00Z",
            )
        )
        return entries

    monkeypatch.setattr(history_api, "list_phase_entries", list_with_ban)
    res = client.get(
        f"/api/history?game_id={gid}",
        headers={**auth_headers(CAROL_ID, "carol@test.com"), "X-Passcode": "Secret1901"},
    )
    assert res.status_code == 403


def test_start_game_does_not_delete_press_when_start_fails(monkeypatch):
    import api.waiting_room as waiting_room_api
    from storage.press import GAME_PRESS

    res = client.post(
        "/api/games",
        json={
            "name": "No-Press Lobby",
            "creator_power": "FRANCE",
            "user_id": ALICE_ID,
            "is_private": False,
            "rules": {"press": "none"},
        },
        headers=alice_headers(),
    )
    assert res.status_code == 200, res.text
    gid = res.json()["game_id"]

    delete_called = False

    async def spy_delete_press(game_id: str, _all_powers=()) -> bool:
        nonlocal delete_called
        delete_called = True
        return True

    monkeypatch.setattr(waiting_room_api, "delete_chat_press", spy_delete_press)
    # Only 1 player seated -> start_problem returns 409 without deleting waiting-room press.
    start_res = client.post(f"/api/games/{gid}/start", json={}, headers=alice_headers())
    assert start_res.status_code == 409
    assert delete_called is False
    GAME_PRESS.pop(gid, None)


def test_read_press_spectator_returns_404_when_private_game_deleted_mid_await(monkeypatch):
    import api.press as press_api
    from storage.store import evict_game

    gid = secret_plan_match(private=True)
    # Post a public message so spectator_feed would return content if not blocked.
    post_res = client.post(
        f"/api/press?game_id={gid}",
        json={"power": "FRANCE", "body": "Secret private public box"},
        headers=alice_headers(),
    )
    assert post_res.status_code == 200, post_res.text

    orig_load = press_api.press_of

    async def load_with_delete(game_id: str, **kwargs):
        result = await orig_load(game_id, **kwargs)
        evict_game(game_id)
        return result

    monkeypatch.setattr(press_api, "press_of", load_with_delete)
    res = client.get(
        f"/api/press?game_id={gid}",
        headers={**auth_headers(CAROL_ID, "carol@test.com"), "X-Passcode": "Secret1901"},
    )
    assert res.status_code == 404
    assert "Secret private public box" not in res.text


def test_save_sandbox_rejects_if_banned_during_history_collect(monkeypatch):
    import api.games as games_api
    from domain.game_state import GameBan

    gid = secret_plan_match(private=True)
    orig_collect = games_api.collect_export_history

    async def collect_with_ban(game_id: str):
        history = await orig_collect(game_id)
        GAME_SUMMARIES[game_id].bans.append(
            GameBan(
                user_id=CAROL_ID,
                display_name="Carol",
                reason="host_ban",
                banned_by=ALICE_ID,
                banned_at="2026-01-01T00:00:00Z",
            )
        )
        return history

    monkeypatch.setattr(games_api, "collect_export_history", collect_with_ban)
    res = client.post(
        f"/api/games/save-sandbox?game_id={gid}",
        json={"name": "Snuck Copy", "user_id": CAROL_ID},
        headers={**auth_headers(CAROL_ID, "carol@test.com"), "X-Passcode": "Secret1901"},
    )
    assert res.status_code == 403


def test_adjudicate_does_not_apply_stale_admin_entry_when_turn_advances_mid_await(monkeypatch):
    import api.admin_utils as admin_utils

    gid = secret_plan_match(private=False)
    orig_build = admin_utils.build_admin_log_entry

    async def build_while_turn_advances(game, summary_lines, current_user):
        entry = await orig_build(game, summary_lines, current_user)
        GAMES[gid].season = "Fall"
        return entry

    monkeypatch.setattr(admin_utils, "build_admin_log_entry", build_while_turn_advances)
    res = client.post(f"/api/adjudicate?game_id={gid}", headers=alice_headers())
    assert res.status_code == 200, res.text
    # Fall was NOT adjudicated with Spring's stale admin entry.
    assert GAMES[gid].season == "Fall"
    assert not GAMES[gid].admin_log
