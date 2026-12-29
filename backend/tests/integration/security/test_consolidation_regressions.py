"""Regression tests for behavioral drifts fixed during backend shared-component consolidation."""

import asyncio
from datetime import UTC, datetime

from domain.game_state import GameBan, GameParticipant, MultiplayerGameSummary
from domain.orders import Order, OrderType
from fastapi.testclient import TestClient
from main import app
from scenarios.presets import build_scenario
from security.auth import AuthUser, get_current_user
from services.account_deletion import delete_account
from services.search_service import search_games, search_users
from storage import supabase
from storage.profiles import ProfileRecord
from storage.store import GAME_SUMMARIES, GAMES

HOST_ID = "11111111-1111-4111-8111-111111111111"
PLAYER_ID = "22222222-2222-4222-8222-222222222222"


def _make_active_match(gid: str) -> None:
    game = build_scenario("standard_1901", "FRANCE", gid)
    now = datetime.now(UTC).isoformat()
    GAMES[gid] = game
    GAME_SUMMARIES[gid] = MultiplayerGameSummary(
        game_id=gid,
        name="Consolidation Match",
        status="active",
        creator_id=HOST_ID,
        created_at=now,
        participants={
            "FRANCE": GameParticipant(
                user_id=HOST_ID, display_name="Host", power="FRANCE", joined_at=now
            ),
            "GERMANY": GameParticipant(
                user_id=PLAYER_ID, display_name="Player", power="GERMANY", joined_at=now
            ),
        },
    )


def _make_sandbox(gid: str) -> None:
    game = build_scenario("standard_1901", "FRANCE", gid)
    now = datetime.now(UTC).isoformat()
    GAMES[gid] = game
    GAME_SUMMARIES[gid] = MultiplayerGameSummary(
        game_id=gid,
        name="Study Board",
        status="active",
        creator_id=HOST_ID,
        created_at=now,
        is_sandbox=True,
        participants={
            "FRANCE": GameParticipant(
                user_id=HOST_ID, display_name="Host", power="FRANCE", joined_at=now
            )
        },
    )


def test_hosted_anonymous_surrender_and_press_on_sandbox_return_401_not_409(monkeypatch):
    gid = "saved_sbx_auth_first"
    _make_sandbox(gid)
    monkeypatch.setenv("ENVIRONMENT", "production")
    monkeypatch.setattr(supabase, "is_persistence_enabled", lambda: False)
    try:
        client = TestClient(app)
        surr = client.post(f"/api/games/{gid}/surrender", json={"power": "FRANCE"})
        assert surr.status_code == 401

        press = client.post(
            f"/api/press?game_id={gid}",
            json={"power": "FRANCE", "body": "hello"},
        )
        assert press.status_code == 401
    finally:
        GAMES.pop(gid, None)
        GAME_SUMMARIES.pop(gid, None)


def test_single_order_clearing_finalization_broadcasts_lobby(monkeypatch):
    gid = "mp_single_order_lobby"
    _make_active_match(gid)
    GAMES[gid].finalized_powers.append("FRANCE")
    lobby_calls: list[bool] = []

    async def fake_lobby_broadcast():
        lobby_calls.append(True)

    monkeypatch.setattr("services.turn_service.broadcast_lobby_update", fake_lobby_broadcast)
    app.dependency_overrides[get_current_user] = lambda: AuthUser(
        user_id=HOST_ID, email=None, is_authenticated=True
    )
    try:
        client = TestClient(app)
        unit = next(u for u in GAMES[gid].units if u.power == "FRANCE")
        order = Order(
            unit_id=unit.id,
            power="FRANCE",
            unit_type=unit.unit_type,
            origin=unit.province,
            order_type=OrderType.HOLD,
            is_explicit=True,
        )
        resp = client.post(
            f"/api/order?game_id={gid}",
            json={"order": order.model_dump(mode="json")},
        )
        assert resp.status_code == 200
        assert "FRANCE" not in GAMES[gid].finalized_powers
        assert lobby_calls == [True]
    finally:
        app.dependency_overrides.clear()
        GAMES.pop(gid, None)
        GAME_SUMMARIES.pop(gid, None)


def test_account_deletion_marks_vacated_power_in_surrendered_powers(monkeypatch):
    gid = "mp_acct_del_surrender"
    _make_active_match(gid)

    async def ok_true(_uid: str) -> bool:
        return True

    async def noop(*_args, **_kwargs) -> None:
        return None

    monkeypatch.setattr(supabase, "is_persistence_enabled", lambda: False)
    monkeypatch.setattr(supabase, "forget_account_in_db", ok_true)
    monkeypatch.setattr(supabase, "delete_auth_user", ok_true)
    monkeypatch.setattr("services.account_deletion.broadcast_lobby_update", noop)
    monkeypatch.setattr("services.turn_service.broadcast_game_update", noop)
    try:
        tally = asyncio.run(delete_account(PLAYER_ID))
        assert tally.vacated_games == 1
        assert "GERMANY" in GAMES[gid].surrendered_powers
        assert "GERMANY" not in GAME_SUMMARIES[gid].participants
    finally:
        GAMES.pop(gid, None)
        GAME_SUMMARIES.pop(gid, None)


def test_search_users_counts_surrendered_participants_and_respects_private_host_ban():
    now = datetime.now(UTC).isoformat()
    pub = MultiplayerGameSummary(
        game_id="mp_pub_surr",
        name="Public War",
        status="active",
        creator_id=HOST_ID,
        created_at=now,
        participants={
            "FRANCE": GameParticipant(
                user_id=HOST_ID, display_name="Host", power="FRANCE", joined_at=now
            )
        },
        surrendered_participants=[
            GameParticipant(
                user_id=PLAYER_ID,
                display_name="Player",
                power="GERMANY",
                joined_at=now,
                surrendered=True,
            )
        ],
    )
    priv_banned = MultiplayerGameSummary(
        game_id="mp_priv_banned",
        name="Secret Club",
        status="active",
        creator_id=HOST_ID,
        created_at=now,
        is_private=True,
        has_passcode=True,
        participants={
            "FRANCE": GameParticipant(
                user_id=HOST_ID, display_name="Host", power="FRANCE", joined_at=now
            )
        },
        surrendered_participants=[
            GameParticipant(
                user_id=PLAYER_ID,
                display_name="Player",
                power="ITALY",
                joined_at=now,
                surrendered=True,
            )
        ],
        bans=[
            GameBan(
                user_id=PLAYER_ID,
                display_name="Player",
                reason="host_ban",
                banned_by=HOST_ID,
                banned_at=now,
            )
        ],
    )
    known = {
        HOST_ID: ProfileRecord(user_id=HOST_ID, display_name="Host"),
        PLAYER_ID: ProfileRecord(user_id=PLAYER_ID, display_name="Player"),
    }
    summaries = {pub.game_id: pub, priv_banned.game_id: priv_banned}

    hits = search_users("Host", known, summaries, viewer_id=PLAYER_ID, limit=5)
    assert len(hits) == 1
    # Counts the surrendered public game, excludes the private match where viewer is host-banned.
    assert hits[0].shared_games_count == 1

    # Host-only creator check works via is_creator and redacts for strangers.
    stranger_hits = search_games("mp_priv_banned", summaries, viewer_id="stranger", limit=5)
    assert len(stranger_hits) == 1
    assert stranger_hits[0].name == "Private campaign"
    assert stranger_hits[0].player_count == 0
