"""Unit tests for building a finished game's statistics record (`engine/game_record.py`)."""

from unittest.mock import patch

import engine.stats as stats_engine
from domain.game_state import GameParticipant, GameState, MultiplayerGameSummary
from engine.adjudicator.resolver import adjudicate_turn
from engine.game_record import build_game_record, compute_ledger_and_facts, is_stats_eligible
from engine.stats import compute_campaign_stats
from engine.stats_extras import BOUNCES, CAPTURES, move_key
from scenarios.dev_campaigns import build_one_turn_from_win_scenario

GAME_ID = "mp_abc123"


def _won_campaign() -> tuple[list[GameState], GameState]:
    """The dev 1901-1906 campaign played one more turn, so France takes its 18th centre."""
    from scenarios.dev_campaigns import _simulate_one_turn_from_win_campaign

    history, last = _simulate_one_turn_from_win_campaign(GAME_ID)
    res = adjudicate_turn(
        last.units, last.orders, last.ownership, last.season, last.year, last.phase
    )
    assert res.winner == "FRANCE"
    snap = last.model_copy(deep=True)
    snap.preview = None
    history = [*history, snap]
    game = last.model_copy(
        update={
            "season": res.next_season,
            "year": res.next_year,
            "phase": res.next_phase,
            "units": res.new_units,
            "ownership": res.new_ownership,
            "orders": {},
            "winner": "FRANCE",
            "preview": None,
        }
    )
    return history, game


def _summary(**overrides) -> MultiplayerGameSummary:
    seats = {
        "u1": GameParticipant(user_id="u1", power="FRANCE", joined_at="t"),
        "u2": GameParticipant(user_id="u2", power="ENGLAND", joined_at="t"),
    }
    fields = {
        "game_id": GAME_ID,
        "name": "Test",
        "created_at": "2026-12-01T00:00:00+00:00",
        "completed_at": "2026-12-05T00:00:00+00:00",
        "status": "completed",
        "winner": "FRANCE",
        "participants": seats,
    }
    fields.update(overrides)
    return MultiplayerGameSummary(**fields)


def test_record_ledger_matches_the_war_ledger_and_adjudicates_each_phase_once():
    history, game = _won_campaign()
    expected = compute_campaign_stats(history, game)

    with patch.object(stats_engine, "adjudicate_turn", wraps=stats_engine.adjudicate_turn) as spy:
        record = build_game_record(history, game, _summary())
    assert spy.call_count == len([s for s in history if s.phase != "Admin"])

    ledger = record.ledger.model_dump(exclude={"openings", "hot_provinces"})
    assert ledger == expected.model_dump(exclude={"openings", "hot_provinces"})


def test_record_outcomes_scs_and_seats():
    history, game = _won_campaign()
    record = build_game_record(history, game, _summary(is_private=True))
    by_power = {p.power: p for p in record.powers}

    assert record.winner == "FRANCE" and record.outcome == "solo"
    assert record.is_private is True
    assert record.seat_count == 2
    assert record.phase_count == len(history)
    assert (record.start_year, record.end_year, record.end_season) == (1901, 1906, "Fall")
    assert by_power["FRANCE"].outcome == "solo"
    assert by_power["FRANCE"].final_scs >= 18
    assert by_power["FRANCE"].seated and by_power["ENGLAND"].seated
    assert not by_power["RUSSIA"].seated
    for p in record.powers:
        assert p.outcome in {"solo", "survived", "eliminated", "surrendered"}
        if p.outcome == "eliminated":
            assert p.final_scs == 0 and p.eliminated_year is not None
        else:
            assert p.eliminated_year is None
        assert p.power not in p.support_to and p.power not in p.attacks_on
        assert all(n > 0 for n in p.support_to.values())


def test_record_keeps_openings_moves_and_province_heat():
    history, game = _won_campaign()
    record = build_game_record(history, game, _summary())
    by_power = {p.power: p for p in record.powers}

    england = by_power["ENGLAND"]
    assert england.opening_orders == "A LVP - YOR;F EDI - NWG;F LON - NTH"
    assert record.ledger.openings["ENGLAND"].names == ["Northern Opening, Yorkshire Variation"]
    assert england.move_counts[move_key("Spring", "F LON - NTH")] >= 1
    assert england.orders_explicit <= england.orders_total

    # Austria and Russia both move into Galicia in Spring 1901 and bounce.
    assert record.province_stats["GAL"][BOUNCES] >= 1
    assert sum(v[CAPTURES] for v in record.province_stats.values()) > 0
    assert record.ledger.hot_provinces, "the ledger lists the most fought-over provinces"
    assert record.movement_turns == len([s for s in history if s.phase == "Movement"])


def test_ledger_and_facts_on_an_unplayed_game_are_empty():
    game = build_one_turn_from_win_scenario(game_id=GAME_ID)
    ledger, facts = compute_ledger_and_facts([], game)
    assert ledger.turns_resolved == 0
    assert ledger.openings == {} and ledger.hot_provinces == []
    assert facts.movement_turns == 0


def test_only_won_human_matches_are_eligible():
    assert is_stats_eligible(GAME_ID, _summary())
    assert not is_stats_eligible(GAME_ID, None)
    assert not is_stats_eligible(GAME_ID, _summary(winner=None))
    assert not is_stats_eligible(GAME_ID, _summary(is_sandbox=True))
    assert not is_stats_eligible(GAME_ID, _summary(is_draft=True))
    for gid in (
        "proto_1901",
        "solo_1234abcd",
        "saved_1234abcd",
        "sbx_1234abcd",
        "dev_one_turn_win",
    ):
        assert not is_stats_eligible(gid, _summary(game_id=gid))
    bots = {"b": GameParticipant(user_id="bot_france", power="FRANCE", joined_at="t")}
    assert not is_stats_eligible(GAME_ID, _summary(participants=bots))


def test_a_drawn_match_is_eligible_and_recorded_as_a_draw():
    history, won = _won_campaign()
    game = won.model_copy(update={"winner": None, "draw_powers": ["ENGLAND", "FRANCE"]})
    summary = _summary(winner=None, draw_powers=["ENGLAND", "FRANCE"])
    assert is_stats_eligible(GAME_ID, summary)

    record = build_game_record(history, game, summary)
    assert record.outcome == "draw" and record.winner is None
    by_power = {p.power: p for p in record.powers}
    assert by_power["FRANCE"].outcome == "survived"
    assert all(p.outcome != "solo" for p in record.powers)
