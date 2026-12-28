"""Integration tests for POST /api/internal/tick-deadlines (issue #433)."""

import pytest
import storage.supabase as supabase
from domain.game_state import GameState, MultiplayerGameSummary, TimerStage
from storage.phases import GAME_HISTORY
from storage.store import GAME_SUMMARIES, GAMES, evict_game
from storage.supabase_codec import LoadedGame
from tests.integration.api.helpers import make_auth_headers
from tests.integration.api.turn_clock.helpers import (
    make_match,
    run_out,
    run_vote,
    start_clock,
    turn_label,
    vote,
)
from tests.ws_testing import receive_json

TICK_SECRET = "offline-tick-test-secret-32-chars"


@pytest.fixture(autouse=True)
def _clean_tick_env(monkeypatch, forget_games_made_by_test):
    del forget_games_made_by_test
    monkeypatch.setenv("INTERNAL_TICK_SECRET", TICK_SECRET)


def _tick_headers(token: str = TICK_SECRET) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def test_internal_tick_requires_configured_secret(client, monkeypatch):
    monkeypatch.delenv("INTERNAL_TICK_SECRET", raising=False)
    assert client.post("/api/internal/tick-deadlines").status_code == 503

    monkeypatch.setenv("INTERNAL_TICK_SECRET", "   ")
    assert client.post("/api/internal/tick-deadlines", headers=_tick_headers()).status_code == 503


def test_internal_tick_rejects_missing_or_wrong_bearer_token(client):
    assert client.post("/api/internal/tick-deadlines").status_code == 401
    assert (
        client.post(
            "/api/internal/tick-deadlines",
            headers={"Authorization": f"Basic {TICK_SECRET}"},
        ).status_code
        == 401
    )
    assert (
        client.post(
            "/api/internal/tick-deadlines", headers=_tick_headers("wrong-token")
        ).status_code
        == 401
    )


def test_internal_tick_rejects_non_ascii_bearer_token(client):
    res = client.post(
        "/api/internal/tick-deadlines",
        headers={b"Authorization": b"Bearer \xe9"},
    )
    assert res.status_code == 401


def test_internal_tick_response_exposes_only_counts_with_hidden_orders(client):
    gid = make_match(client, powers=["FRANCE", "ENGLAND"])
    start_clock(client, gid)
    run_vote(client, gid)

    game = GAMES[gid]
    fra_army = next(u for u in game.units if u.province == "PAR")
    eng_fleet = next(u for u in game.units if u.province == "LON")
    assert (
        client.post(
            f"/api/order?game_id={gid}",
            json={
                "order": {
                    "unit_id": fra_army.id,
                    "power": "FRANCE",
                    "unit_type": "A",
                    "origin": "PAR",
                    "order_type": "MOVE",
                    "target": "BUR",
                }
            },
        ).status_code
        == 200
    )
    assert (
        client.post(
            f"/api/order?game_id={gid}",
            json={
                "order": {
                    "unit_id": eng_fleet.id,
                    "power": "ENGLAND",
                    "unit_type": "F",
                    "origin": "LON",
                    "order_type": "MOVE",
                    "target": "ENG",
                }
            },
        ).status_code
        == 200
    )

    run_out(gid)
    res = client.post("/api/internal/tick-deadlines", headers=_tick_headers())
    assert res.status_code == 200
    body = res.json()
    assert set(body.keys()) == {"checked", "advanced", "skipped", "errors"}
    assert body == {"checked": 1, "advanced": 1, "skipped": 0, "errors": 0}
    raw_text = res.text
    for secret_term in (gid, "FRANCE", "ENGLAND", "BUR", "ENG", "PAR", "LON"):
        assert secret_term not in raw_text


def test_cold_start_running_deadline_loads_resolves_persists_and_unloads(client, monkeypatch):
    gid = make_match(client, powers=["FRANCE", "ENGLAND"])
    start_clock(client, gid)
    run_vote(client, gid)

    game = GAMES[gid]
    army = next(u for u in game.units if u.province == "PAR")
    assert (
        client.post(
            f"/api/order?game_id={gid}",
            json={
                "order": {
                    "unit_id": army.id,
                    "power": "FRANCE",
                    "unit_type": "A",
                    "origin": "PAR",
                    "order_type": "MOVE",
                    "target": "BUR",
                }
            },
        ).status_code
        == 200
    )
    run_out(gid)

    persisted_state = GameState.model_validate(GAMES[gid].model_dump(mode="json"))
    persisted_summary = MultiplayerGameSummary.model_validate(
        GAME_SUMMARIES[gid].model_dump(mode="json")
    )
    saved_calls: list[dict] = []

    evict_game(gid)
    GAME_SUMMARIES[gid] = persisted_summary

    monkeypatch.setattr(supabase, "is_persistence_enabled", lambda: True)

    async def fake_overdue(now_iso: str, *, limit: int = 25, client=None):
        del now_iso, limit, client
        return [gid]

    async def fake_load(game_id: str, client=None):
        del client
        assert game_id == gid
        return LoadedGame(
            state=persisted_state,
            summary=persisted_summary,
            history=None,
            passcode=None,
            phase_count=0,
            db_id="00000000-0000-0000-0000-000000000001",
        )

    async def fake_save(
        game_id: str,
        state: GameState,
        summary: MultiplayerGameSummary | None = None,
        history=None,
        passcode=None,
        *,
        current_phase_index=None,
        sync_participants=True,
        client=None,
    ):
        del history, passcode, sync_participants, client
        saved_calls.append(
            {
                "game_id": game_id,
                "season": state.season,
                "stage": state.timer.stage if state.timer else None,
                "summary_deadline": summary.deadline if summary else None,
                "timer_deadline": state.timer.deadline if state.timer else None,
                "phase_index": current_phase_index,
            }
        )
        return True

    import storage.phases as phases_storage

    async def fake_flush_phases(game_id: str, client=None):
        del client
        phases_storage.PENDING_PHASE_UPSERTS.pop(game_id, None)
        phases_storage.PENDING_PHASE_TRUNCATE_FROM.pop(game_id, None)
        phases_storage.HISTORY_UNSAVED.discard(game_id)
        return True

    async def fake_sync_participants(*args, **kwargs):
        del args, kwargs
        return True

    monkeypatch.setattr(supabase, "load_overdue_game_ids", fake_overdue)
    monkeypatch.setattr(supabase, "load_game_from_db", fake_load)
    monkeypatch.setattr(supabase, "save_game_to_db", fake_save)
    monkeypatch.setattr(supabase, "sync_participants_to_db", fake_sync_participants)
    monkeypatch.setattr(phases_storage, "flush_phase_mutations", fake_flush_phases)

    res = client.post("/api/internal/tick-deadlines", headers=_tick_headers())
    assert res.status_code == 200
    assert res.json() == {"checked": 1, "advanced": 1, "skipped": 0, "errors": 0}

    # Cold-loaded game with 0 WebSockets is unloaded from GAMES, while summary remains fresh.
    assert gid not in GAMES
    assert gid in GAME_SUMMARIES
    assert GAME_SUMMARIES[gid].season == "Fall"
    assert saved_calls and saved_calls[-1]["season"] == "Fall"
    assert saved_calls[-1]["stage"] == TimerStage.VOTING
    assert saved_calls[-1]["summary_deadline"] is None
    assert saved_calls[-1]["timer_deadline"] is not None
    assert saved_calls[-1]["phase_index"] == 1
    assert any(u.province == "BUR" and u.power == "FRANCE" for u in persisted_state.units)


def test_warm_tick_keeps_connected_game_loaded_and_broadcasts_ws(client):
    gid = make_match(client, powers=["FRANCE", "ENGLAND"])
    start_clock(client, gid)
    run_vote(client, gid)

    with client.websocket_connect(f"/ws/games/{gid}") as ws:
        assert receive_json(ws)["type"] == "game_update"
        run_out(gid)
        res = client.post("/api/internal/tick-deadlines", headers=_tick_headers())
        assert res.status_code == 200
        assert res.json() == {"checked": 1, "advanced": 1, "skipped": 0, "errors": 0}

        while True:
            msg = receive_json(ws)
            if msg["type"] == "game_update" and msg["state"]["season"] == "Fall":
                break

    assert gid in GAMES
    assert turn_label(gid) == "Fall 1901 Movement"


def test_offline_voting_expiry_settles_to_running_or_paused(client):
    gid_voted = make_match(client, powers=["FRANCE", "ENGLAND"])
    start_clock(client, gid_voted)
    assert vote(client, gid_voted, "FRANCE", "20").status_code == 200
    run_out(gid_voted)

    gid_empty = make_match(client, powers=["FRANCE", "ENGLAND"])
    start_clock(client, gid_empty)
    run_out(gid_empty)

    res = client.post("/api/internal/tick-deadlines", headers=_tick_headers())
    assert res.status_code == 200
    assert res.json() == {"checked": 2, "advanced": 2, "skipped": 0, "errors": 0}

    assert GAMES[gid_voted].timer.stage == TimerStage.RUNNING
    assert GAMES[gid_voted].timer.minutes == 20
    assert GAME_SUMMARIES[gid_voted].deadline == GAMES[gid_voted].timer.deadline

    assert GAMES[gid_empty].timer.stage == TimerStage.PAUSED
    assert GAMES[gid_empty].timer.deadline is None
    assert GAME_SUMMARIES[gid_empty].deadline is None


def test_repeat_tick_is_idempotent_and_skips_non_eligible_games(client, monkeypatch):
    gid = make_match(client, powers=["FRANCE", "ENGLAND"])
    start_clock(client, gid)
    run_vote(client, gid)
    run_out(gid)

    # Create a waiting lobby and a solo sandbox with expired-looking timers; neither should advance.
    waiting_gid = client.post(
        "/api/games",
        json={"name": "Waiting", "creator_power": "FRANCE", "user_id": "w_host"},
    ).json()["game_id"]
    sandbox_gid = client.post(
        "/api/games/new-sandbox",
        json={"name": "Sandbox"},
        headers=make_auth_headers("sbx_user", "sbx@test.com"),
    ).json()["game_id"]

    first = client.post("/api/internal/tick-deadlines", headers=_tick_headers())
    assert first.status_code == 200
    assert first.json() == {"checked": 1, "advanced": 1, "skipped": 0, "errors": 0}
    assert len(GAME_HISTORY[gid]) == 1

    # Immediate repeat finds nothing overdue.
    second = client.post("/api/internal/tick-deadlines", headers=_tick_headers())
    assert second.status_code == 200
    assert second.json() == {"checked": 0, "advanced": 0, "skipped": 0, "errors": 0}
    assert len(GAME_HISTORY[gid]) == 1

    # Even if DB returns non-eligible ids, they are safely skipped without advancing.
    monkeypatch.setattr(supabase, "is_persistence_enabled", lambda: True)

    async def fake_overdue(now_iso: str, *, limit: int = 25, client=None):
        del now_iso, limit, client
        return [waiting_gid, sandbox_gid, "missing_room"]

    async def fake_load_missing(game_id: str, client=None):
        del game_id, client
        return None

    monkeypatch.setattr(supabase, "load_overdue_game_ids", fake_overdue)
    monkeypatch.setattr(supabase, "load_game_from_db", fake_load_missing)

    third = client.post("/api/internal/tick-deadlines", headers=_tick_headers())
    assert third.status_code == 200
    assert third.json() == {"checked": 3, "advanced": 0, "skipped": 3, "errors": 0}


def test_tick_isolates_per_game_errors(client, monkeypatch):
    gid_bad = make_match(client, powers=["FRANCE", "ENGLAND"])
    start_clock(client, gid_bad)
    run_vote(client, gid_bad)
    run_out(gid_bad)

    gid_good = make_match(client, powers=["FRANCE", "ENGLAND"])
    start_clock(client, gid_good)
    run_vote(client, gid_good)
    run_out(gid_good)

    import api.internal as internal_api

    real_tick = internal_api.turn_service.tick_timer

    async def flaky_tick(game: GameState) -> None:
        if game.game_id == gid_bad:
            raise RuntimeError("boom")
        await real_tick(game)

    monkeypatch.setattr(internal_api.turn_service, "tick_timer", flaky_tick)

    res = client.post("/api/internal/tick-deadlines", headers=_tick_headers())
    assert res.status_code == 200
    assert res.json() == {"checked": 2, "advanced": 1, "skipped": 0, "errors": 1}
    assert turn_label(gid_good) == "Fall 1901 Movement"
    assert turn_label(gid_bad) == "Spring 1901 Movement"
