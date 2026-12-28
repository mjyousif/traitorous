"""Who a turn waits for: unclaimed powers, retreats, surrenders and players who leave."""

from domain.orders import OrderType
from engine.order_utils import (
    get_required_finalizing_powers,
)
from fastapi.testclient import TestClient
from main import app
from storage.store import GAME_SUMMARIES, GAMES
from tests.integration.api.helpers import (
    _auth_headers,
    _dislodge_russia_in_silesia,
    _finalize,
    _place_unit,
    _remove_unit,
    _seated_game,
    _set_turn,
)

client = TestClient(app)


def _claim(game_id, power, user_id):
    res = client.post(
        f"/api/games/{game_id}/join",
        json={"power": power, "user_id": user_id, "email": f"{user_id}@test.com"},
    )
    assert res.status_code == 200


def test_phases_with_only_unclaimed_powers_involved_resolve_by_themselves():
    game_id = _seated_game()
    _set_turn(game_id, "Fall", "Movement")
    _remove_unit(game_id, "RUS_A_WAR")  # Russia alone has an adjustment to make this Winter

    _finalize(game_id, "FRANCE")
    state = _finalize(game_id, "GERMANY")["state"]

    assert (state["season"], state["year"], state["phase"]) == ("Spring", 1902, "Movement")


def test_host_forced_turn_also_skips_phases_nobody_has_to_act_in():
    game_id = _seated_game()
    _set_turn(game_id, "Fall", "Movement")
    _remove_unit(game_id, "RUS_A_WAR")

    state = client.post(f"/api/adjudicate?game_id={game_id}", headers=_auth_headers()).json()

    assert (state["season"], state["year"], state["phase"]) == ("Spring", 1902, "Movement")


def test_unclaimed_powers_retreat_phase_plays_out_without_anyone():
    game_id = _seated_game()
    _dislodge_russia_in_silesia(game_id)

    _finalize(game_id, "GERMANY")
    state = _finalize(game_id, "FRANCE")["state"]

    assert (state["season"], state["phase"]) == ("Fall", "Movement")
    assert not any(u["id"] == "RUS_A_WAR" for u in state["units"])


def test_a_retreat_that_concerns_a_player_still_waits_for_them():
    game_id = _seated_game()
    _place_unit(game_id, "GER_A_BER", "SIL")
    # Russia's seat is empty, so nobody may order it through the API. Set its moves directly.
    _place_unit(game_id, "RUS_A_MOS", "GAL")
    orders = GAMES[game_id].orders
    orders["RUS_A_WAR"] = orders["RUS_A_WAR"].model_copy(
        update={"order_type": OrderType.MOVE, "target": "SIL", "is_explicit": True}
    )
    orders["RUS_A_MOS"] = orders["RUS_A_MOS"].model_copy(
        update={
            "order_type": OrderType.SUPPORT,
            "aux_unit_origin": "WAR",
            "target": "SIL",
            "is_explicit": True,
        }
    )

    _finalize(game_id, "FRANCE")
    state = _finalize(game_id, "GERMANY")["state"]

    assert state["phase"] == "Retreats"


def test_turn_resolves_when_the_last_unready_player_surrenders():
    game_id = _seated_game()
    _claim(game_id, "RUSSIA", "cal")
    _finalize(game_id, "FRANCE")
    _finalize(game_id, "RUSSIA")

    res = client.post(
        f"/api/games/{game_id}/surrender",
        json={"power": "GERMANY", "user_id": "bob", "leave": False},
    )

    assert res.status_code == 200
    assert res.json()["state"]["season"] == "Fall"


def test_turn_resolves_when_the_last_unready_player_leaves():
    game_id = _seated_game()
    _claim(game_id, "RUSSIA", "cal")
    _finalize(game_id, "FRANCE")
    _finalize(game_id, "RUSSIA")

    res = client.post(
        f"/api/games/{game_id}/surrender",
        json={"power": "GERMANY", "user_id": "bob"},
    )

    assert res.status_code == 200
    assert GAMES[game_id].season == "Fall"


def test_a_match_with_nobody_left_playing_does_not_run_on_by_itself():
    game_id = _seated_game()
    for power, user_id in (("FRANCE", "host"), ("GERMANY", "bob")):
        client.post(
            f"/api/games/{game_id}/surrender",
            json={"power": power, "user_id": user_id, "leave": False},
        )

    assert GAMES[game_id].season == "Spring"
    assert GAMES[game_id].phase == "Movement"


def test_a_power_with_no_room_to_build_is_not_waited_for():
    game_id = _seated_game()
    game = GAMES[game_id]
    game.builds = {
        "FRANCE": {"count": 1, "homes": []},
        "GERMANY": {"count": 1, "homes": ["KIE"]},
    }
    game.season, game.phase = "Winter", "Adjustments"

    assert get_required_finalizing_powers(game, GAME_SUMMARIES[game_id]) == ["GERMANY"]


def test_retreat_consensus_is_read_from_dislodged_units():
    game_id = _seated_game()
    game = GAMES[game_id]
    game.season, game.phase = "Spring", "Retreats"
    next(u for u in game.units if u.id == "GER_A_BER").is_dislodged = True
    game.retreats = None

    assert get_required_finalizing_powers(game, GAME_SUMMARIES[game_id]) == ["GERMANY"]


def test_summary_required_powers_for_equilibrium_winter_and_mine_endpoint():
    game_id = _seated_game()
    _set_turn(game_id, "Fall", "Movement")
    _remove_unit(game_id, "GER_A_BER")  # Germany now has 2 units / 3 centers; France is 3 / 3

    _finalize(game_id, "FRANCE")
    state = _finalize(game_id, "GERMANY")["state"]
    assert (state["season"], state["phase"]) == ("Winter", "Adjustments")

    summary_res = client.get(f"/api/games/{game_id}")
    assert summary_res.status_code == 200
    assert summary_res.json()["required_powers"] == ["GERMANY"]

    mine_res = client.get("/api/games/mine", headers=_auth_headers())
    assert mine_res.status_code == 200
    mine = next(g for g in mine_res.json() if g["game_id"] == game_id)
    assert mine["required_powers"] == ["GERMANY"]


def test_summary_required_powers_is_empty_for_pregame_completed_sandbox_and_redacted():
    from security.secrecy import redact_private_summary

    # Pregame waiting room
    pregame_res = client.post(
        "/api/games",
        json={
            "name": "Pregame",
            "creator_power": "FRANCE",
            "user_id": "host",
            "email": "host@test.com",
        },
    )
    assert pregame_res.status_code == 200
    assert pregame_res.json()["required_powers"] == []

    # Completed match
    game_id = _seated_game()
    GAMES[game_id].winner = "FRANCE"
    summary_res = client.get(f"/api/games/{game_id}")
    assert summary_res.status_code == 200
    assert summary_res.json()["required_powers"] == []

    # Redacted private match never leaks required_powers to an outsider
    private_id = _seated_game()
    GAME_SUMMARIES[private_id].is_private = True
    GAME_SUMMARIES[private_id].has_passcode = True
    outsider_res = client.get(f"/api/games/{private_id}")
    assert outsider_res.status_code == 200
    assert outsider_res.json()["required_powers"] == []
    assert redact_private_summary(GAME_SUMMARIES[private_id]).required_powers == []

    # Saved sandbox
    sbx_res = client.post(
        "/api/games/new-sandbox",
        json={"name": "Study"},
        headers=_auth_headers(),
    )
    assert sbx_res.status_code == 200
    assert sbx_res.json()["required_powers"] == []


def test_concurrent_finalize_calls_never_skip_the_next_turn(monkeypatch):
    import asyncio

    import api.turns as turns_api
    from domain.requests import FinalizeRequest

    game_id = _seated_game()
    game = GAMES[game_id]
    _finalize(game_id, "FRANCE")

    real_publish = turns_api.publish_game_state
    both_waiting = asyncio.Event()
    entered = 0

    async def yielding_publish(g, **kwargs):
        nonlocal entered
        entered += 1
        if entered == 2:
            both_waiting.set()
        await asyncio.wait_for(both_waiting.wait(), timeout=2.0)
        return await real_publish(g, **kwargs)

    monkeypatch.setattr(turns_api, "publish_game_state", yielding_publish)

    async def run():
        req = FinalizeRequest(power="GERMANY", force=True, turn="Spring 1901 Movement")
        await asyncio.gather(
            turns_api.finalize_power_orders(req, game_id=game_id, current_user=None),
            turns_api.finalize_power_orders(req, game_id=game_id, current_user=None),
        )

    asyncio.run(run())
    assert (game.season, game.year, game.phase) == ("Fall", 1901, "Movement")


def test_concurrent_finalize_and_expired_timer_never_skip_the_next_turn(monkeypatch):
    import asyncio
    import time

    import api.turns as turns_api
    from domain.game_state import PhaseTimer, TimerStage
    from domain.requests import FinalizeRequest
    from services import turn_service

    game_id = _seated_game()
    game = GAMES[game_id]
    game.timer = PhaseTimer(
        stage=TimerStage.RUNNING,
        deadline=time.time() - 5.0,
        minutes=15,
        players=["FRANCE", "GERMANY"],
    )
    _finalize(game_id, "FRANCE")

    real_publish = turns_api.publish_game_state
    published = asyncio.Event()
    proceed = asyncio.Event()

    async def paused_publish(g, **kwargs):
        published.set()
        await asyncio.wait_for(proceed.wait(), timeout=2.0)
        return await real_publish(g, **kwargs)

    monkeypatch.setattr(turns_api, "publish_game_state", paused_publish)

    async def run():
        req = FinalizeRequest(power="GERMANY", force=True, turn="Spring 1901 Movement")
        finalize_task = asyncio.create_task(
            turns_api.finalize_power_orders(req, game_id=game_id, current_user=None)
        )
        await asyncio.wait_for(published.wait(), timeout=2.0)
        await turn_service.tick_timer(game)
        proceed.set()
        await finalize_task

    asyncio.run(run())
    assert (game.season, game.year, game.phase) == ("Fall", 1901, "Movement")


def test_unfinalize_during_publish_yield_cancels_auto_adjudication(monkeypatch):
    import asyncio

    import api.turns as turns_api
    from domain.requests import FinalizeRequest, SetPowerRequest

    game_id = _seated_game()
    game = GAMES[game_id]
    _finalize(game_id, "FRANCE")

    real_publish = turns_api.publish_game_state
    yielded = asyncio.Event()
    unfinalized = asyncio.Event()

    async def yielding_publish(g, **kwargs):
        yielded.set()
        await asyncio.wait_for(unfinalized.wait(), timeout=2.0)
        return await real_publish(g, **kwargs)

    monkeypatch.setattr(turns_api, "publish_game_state", yielding_publish)

    async def run():
        req = FinalizeRequest(power="GERMANY", force=True, turn="Spring 1901 Movement")
        finalize_task = asyncio.create_task(
            turns_api.finalize_power_orders(req, game_id=game_id, current_user=None)
        )
        await asyncio.wait_for(yielded.wait(), timeout=2.0)
        monkeypatch.setattr(turns_api, "publish_game_state", real_publish)
        await turns_api.unfinalize_power_orders(
            SetPowerRequest(power="FRANCE"), game_id=game_id, current_user=None
        )
        unfinalized.set()
        await finalize_task

    asyncio.run(run())
    assert (game.season, game.year, game.phase) == ("Spring", 1901, "Movement")
    assert "FRANCE" not in game.finalized_powers


def test_publish_and_maybe_adjudicate_persists_before_adjudication_failure(monkeypatch):
    """A seat change that triggers adjudication must still be persisted if adjudication raises."""
    import asyncio
    from unittest.mock import AsyncMock

    import pytest
    import services.turn_service as turn_service
    from storage import store

    game_id = _seated_game()
    game = GAMES[game_id]
    persist_mock = AsyncMock()
    monkeypatch.setattr(store, "persist_game", persist_mock)
    monkeypatch.setattr(
        turn_service,
        "execute_adjudication",
        AsyncMock(side_effect=RuntimeError("adjudicator boom")),
    )

    with pytest.raises(RuntimeError, match="adjudicator boom"):
        asyncio.run(
            turn_service.publish_and_maybe_adjudicate(
                game,
                expected_turn="Spring 1901 Movement",
                should_adjudicate=True,
            )
        )

    persist_mock.assert_awaited_once_with(game_id)
