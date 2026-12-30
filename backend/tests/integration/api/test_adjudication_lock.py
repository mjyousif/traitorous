"""A phase resolves once, however many callers decide to resolve it, and chained phases never deadlock."""

import asyncio
from unittest.mock import patch

import pytest
from engine.godip.process import GodipError
from engine.order_utils import turn_label
from services.turn_service import execute_adjudication
from storage.store import ADJUDICATION_LOCKS, GAME_HISTORY, GAMES
from tests.integration.api.helpers import _dislodge_russia_in_silesia, _seated_game

pytestmark = pytest.mark.usefixtures("forget_games_made_by_test")


def _slow_persist():
    async def persist(game_id):
        await asyncio.sleep(0.02)  # Resolving awaits here, which is where a second caller slips in.

    return patch("storage.store.persist_game", persist)


def test_two_resolvers_of_one_turn_resolve_it_once():
    game_id = _seated_game()
    game = GAMES[game_id]
    label = turn_label(game)
    assert label == "Spring 1901 Movement"

    async def run():
        with _slow_persist():
            await asyncio.gather(
                execute_adjudication(game, expected_turn=label),
                execute_adjudication(game, expected_turn=label),
                execute_adjudication(game, expected_turn=label),
            )

    asyncio.run(run())

    assert turn_label(GAMES[game_id]) == "Fall 1901 Movement"
    assert len(GAME_HISTORY[game_id]) == 1


def test_resolver_that_lost_the_race_does_not_resolve_the_next_turn_too():
    game_id = _seated_game()
    game = GAMES[game_id]
    stale = turn_label(game)

    async def run():
        with _slow_persist():
            first = asyncio.ensure_future(execute_adjudication(game, expected_turn=stale))
            await asyncio.sleep(0)  # The first resolver now holds the lock, mid-persist.
            second = await execute_adjudication(game, expected_turn=stale)
            await first
            return second

    second = asyncio.run(run())

    assert second is game
    assert turn_label(game) == "Fall 1901 Movement"


def test_a_phase_the_rules_engine_cannot_resolve_is_still_being_played():
    game_id = _seated_game()
    game = GAMES[game_id]

    with (
        patch("services.turn_service.adjudicate_turn", side_effect=GodipError("no answer")),
        pytest.raises(GodipError),
    ):
        asyncio.run(execute_adjudication(game))
    assert turn_label(game) == "Spring 1901 Movement"

    asyncio.run(execute_adjudication(game))
    assert turn_label(game) == "Fall 1901 Movement"
    assert len(GAME_HISTORY[game_id]) == 1


def test_phases_nobody_waits_for_chain_inside_the_lock_without_deadlock():
    game_id = _seated_game()
    # Germany dislodges Russia, who nobody plays: the Retreats phase has no one to wait for.
    _dislodge_russia_in_silesia(game_id)
    game = GAMES[game_id]
    game.finalized_powers = ["FRANCE", "GERMANY"]

    async def run():
        with _slow_persist():
            await asyncio.wait_for(execute_adjudication(game), timeout=10)

    asyncio.run(run())

    assert turn_label(game) == "Fall 1901 Movement"
    assert [h.phase for h in GAME_HISTORY[game_id]] == ["Movement", "Retreats"]


def test_each_game_has_its_own_lock_and_eviction_forgets_it():
    from storage.store import evict_game

    first, second = _seated_game(), _seated_game()

    async def run():
        from storage.store import adjudication_lock

        assert adjudication_lock(first) is adjudication_lock(first)
        assert adjudication_lock(first) is not adjudication_lock(second)

    asyncio.run(run())
    assert first in ADJUDICATION_LOCKS
    evict_game(first)
    assert first not in ADJUDICATION_LOCKS


def test_a_unit_lost_in_a_phase_that_chained_on_is_still_told_and_the_next_turn_clears_it():
    game_id = _seated_game()
    _dislodge_russia_in_silesia(game_id)
    game = GAMES[game_id]
    game.finalized_powers = ["FRANCE", "GERMANY"]

    asyncio.run(execute_adjudication(game))

    # Russia's army went in the Retreats phase nobody waited for, on the way to Fall.
    assert turn_label(game) == "Fall 1901 Movement"
    assert [(x.power, x.province, x.phase) for x in game.unit_losses] == [
        ("RUSSIA", "SIL", "Retreats")
    ]

    asyncio.run(execute_adjudication(game))
    assert game.unit_losses == []
