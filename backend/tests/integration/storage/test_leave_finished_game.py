"""Leaving a finished game hides it from that player instead of deleting it (#527)."""

import asyncio

from services.turn_service import execute_adjudication
from storage.store import GAME_SUMMARIES, GAMES
from tests.integration.api.helpers import _put_game_one_center_from_a_solo
from tests.integration.storage.helpers import (
    BOB,
    HOST,
    _create_game,
    _join,
    _restart_container,
    _rollback_headers,
    client,
)


def _won_match() -> str:
    game_id = _create_game("FRANCE")
    _join(game_id, "GERMANY", BOB)
    _put_game_one_center_from_a_solo(game_id)
    asyncio.run(execute_adjudication(GAMES[game_id]))
    assert GAMES[game_id].winner == "FRANCE"
    return game_id


def _leave(game_id: str, power: str, player: dict):
    return client.post(
        f"/api/games/{game_id}/leave",
        json={"power": power, "user_id": player["user_id"], "email": player["email"]},
    )


def _my_game_ids() -> list[str]:
    res = client.get("/api/games/mine", headers=_rollback_headers())
    assert res.status_code == 200, res.text
    return [g["game_id"] for g in res.json()]


def test_the_last_player_leaving_a_finished_game_keeps_it(supabase):
    game_id = _won_match()
    history_before = list(GAMES[game_id].turn_history)
    orders_before = GAMES[game_id].model_dump()["orders"]
    assert game_id in _my_game_ids()

    assert _leave(game_id, "GERMANY", BOB).status_code == 200
    res = _leave(game_id, "FRANCE", HOST)
    assert res.status_code == 200, res.text

    # Nothing was deleted: the row, its seats and the board all survive.
    assert game_id in supabase.rows
    assert game_id in GAMES
    seats = supabase.active_participants(game_id)
    assert set(seats) == {"FRANCE", "GERMANY"}
    assert all(seat["hidden_at"] for seat in seats.values())
    assert GAMES[game_id].turn_history == history_before
    assert GAMES[game_id].model_dump()["orders"] == orders_before

    # It is gone from the leaver's own list, but still theirs in the record.
    assert game_id not in _my_game_ids()
    profile = client.get("/api/users/me/profile", headers=_rollback_headers())
    assert profile.status_code == 200, profile.text
    assert game_id in [g["game_id"] for g in profile.json()["historical_games"]["items"]]


def test_one_player_hiding_a_finished_game_leaves_it_for_the_others(supabase):
    game_id = _won_match()

    assert _leave(game_id, "FRANCE", HOST).status_code == 200

    summary = GAME_SUMMARIES[game_id]
    assert summary.participants["FRANCE"].hidden_at
    assert summary.participants["GERMANY"].hidden_at is None
    assert game_id not in _my_game_ids()


def test_a_hidden_finished_game_stays_hidden_after_a_restart(supabase):
    game_id = _won_match()
    assert _leave(game_id, "FRANCE", HOST).status_code == 200

    _restart_container(game_id)
    assert client.get(f"/api/game?game_id={game_id}").status_code == 200

    assert GAME_SUMMARIES[game_id].participants["FRANCE"].hidden_at
    assert game_id not in _my_game_ids()


def test_leaving_a_finished_game_twice_is_refused(supabase):
    game_id = _won_match()
    assert _leave(game_id, "FRANCE", HOST).status_code == 200
    assert _leave(game_id, "FRANCE", HOST).status_code == 400
