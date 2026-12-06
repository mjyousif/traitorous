"""Unit tests for career stats aggregation, shared games, and historical pagination."""

from domain.board import PowerId
from domain.game_state import BoardPreview, GameParticipant, MultiplayerGameSummary
from domain.stats import CampaignStatsResponse, PowerStats
from engine.game_record import power_lines_from_ledger
from services.profile_service import aggregate_career_stats_and_history, build_shared_games


def _completed_summary(
    gid: str,
    name: str,
    *,
    participants: dict[str, tuple[str, bool]],
    winner: PowerId | None = None,
    is_private: bool = False,
    completed_at: str = "2026-11-10T00:00:00Z",
    ownership: dict[str, PowerId] | None = None,
) -> MultiplayerGameSummary:
    return MultiplayerGameSummary(
        game_id=gid,
        name=name,
        status="completed",
        winner=winner,
        completed_at=completed_at,
        season="Fall",
        year=1905,
        phase="Movement",
        created_at="2026-11-01T00:00:00Z",
        is_private=is_private,
        board=BoardPreview(ownership=ownership or {}, units=[]),
        participants={
            pwr: GameParticipant(
                user_id=uid,
                display_name=uid,
                power=pwr,
                joined_at="2026-11-01T00:00:00Z",
                surrendered=surr,
            )
            for pwr, (uid, surr) in participants.items()
        },
    )


def test_aggregate_career_stats_and_private_history_filtering():
    s1 = _completed_summary(
        "mp_win",
        "French Triumph",
        winner="FRANCE",
        completed_at="2026-11-12T00:00:00Z",
        participants={"FRANCE": ("u_target", False), "GERMANY": ("u_other", False)},
    )
    s2 = _completed_summary(
        "mp_priv_surv",
        "Private Cabinet",
        winner="ITALY",
        is_private=True,
        completed_at="2026-11-11T00:00:00Z",
        participants={"FRANCE": ("u_target", False), "ITALY": ("u_other", False)},
    )
    s3 = _completed_summary(
        "mp_elim",
        "Fallen Empire",
        winner="RUSSIA",
        completed_at="2026-11-10T00:00:00Z",
        participants={"GERMANY": ("u_target", False), "RUSSIA": ("u_other", False)},
    )

    stats_by_game = {
        "mp_win": CampaignStatsResponse(
            game_id="mp_win",
            turns_resolved=10,
            powers={
                "FRANCE": PowerStats(
                    power="FRANCE",
                    current_scs=18,
                    units_built=6,
                    units_destroyed=1,
                    foreign_supports_given=3,
                    foreign_supports_received=2,
                )
            },
        ),
        "mp_priv_surv": CampaignStatsResponse(
            game_id="mp_priv_surv",
            turns_resolved=8,
            powers={
                "FRANCE": PowerStats(
                    power="FRANCE",
                    current_scs=4,
                    units_built=2,
                    units_destroyed=2,
                    foreign_supports_given=1,
                    foreign_supports_received=4,
                )
            },
        ),
        "mp_elim": CampaignStatsResponse(
            game_id="mp_elim",
            turns_resolved=6,
            powers={
                "GERMANY": PowerStats(
                    power="GERMANY",
                    current_scs=0,
                    units_built=1,
                    units_destroyed=4,
                    foreign_supports_given=0,
                    foreign_supports_received=1,
                )
            },
        ),
    }

    summaries = {"mp_win": s1, "mp_priv_surv": s2, "mp_elim": s3}
    # The lines a stored record holds are the ones its ledger gives.
    lines_by_game = {
        gid: power_lines_from_ledger(stats, summaries[gid].winner)
        for gid, stats in stats_by_game.items()
    }

    # Stranger sees aggregated stats for all 3 games, but private game is omitted from history list.
    career, stranger_page = aggregate_career_stats_and_history(
        "u_target",
        summaries,
        lines_by_game,
        viewer_id="u_stranger",
        is_self=False,
        page=1,
        page_size=2,
    )
    assert career.games_played == 3
    assert career.solos == 1
    assert career.win_rate == 33.3
    assert career.survived_games == 2
    assert career.survival_rate == 66.7
    assert career.units_created == 9
    assert career.units_destroyed == 7
    assert career.foreign_supports_given == 4
    assert career.foreign_supports_received == 7
    assert career.favorite_nation == "FRANCE"
    assert career.favorite_nation_games == 2

    assert stranger_page.total == 2
    assert [i.game_id for i in stranger_page.items] == ["mp_win", "mp_elim"]
    assert stranger_page.items[0].result == "Solo"
    assert stranger_page.items[1].result == "Eliminated"

    # Self sees all 3 historical games, paginated.
    _, self_page1 = aggregate_career_stats_and_history(
        "u_target",
        summaries,
        lines_by_game,
        viewer_id="u_target",
        is_self=True,
        page=1,
        page_size=2,
    )
    _, self_page2 = aggregate_career_stats_and_history(
        "u_target",
        summaries,
        lines_by_game,
        viewer_id="u_target",
        is_self=True,
        page=2,
        page_size=2,
    )
    assert self_page1.total == 3
    assert [i.game_id for i in self_page1.items] == ["mp_win", "mp_priv_surv"]
    assert [i.game_id for i in self_page2.items] == ["mp_elim"]


def test_build_shared_games_excludes_self_and_sorts_active_before_completed():
    active = MultiplayerGameSummary(
        game_id="mp_act",
        name="Active Match",
        status="active",
        created_at="2026-11-01T00:00:00Z",
        last_moved_at="2026-11-05T00:00:00Z",
        participants={
            "FRANCE": GameParticipant(
                user_id="u_v",
                display_name="V",
                power="FRANCE",
                joined_at="2026-11-01T00:00:00Z",
            ),
            "ITALY": GameParticipant(
                user_id="u_t", display_name="T", power="ITALY", joined_at="2026-11-01T00:00:00Z"
            ),
        },
    )
    done = _completed_summary(
        "mp_done",
        "Old Match",
        winner="ITALY",
        participants={"FRANCE": ("u_v", False), "ITALY": ("u_t", False)},
    )
    summaries = {"mp_act": active, "mp_done": done}

    assert build_shared_games("u_t", "u_t", summaries) == []
    assert build_shared_games(None, "u_t", summaries) == []

    shared = build_shared_games("u_v", "u_t", summaries)
    assert [s.game_id for s in shared] == ["mp_act", "mp_done"]
    assert shared[0].viewer_power == "FRANCE"
    assert shared[0].target_power == "ITALY"
    assert shared[1].outcome == "Solo"


def test_a_shared_draw_counts_as_a_draw_for_its_members_only():
    drawn = _completed_summary(
        "mp_draw",
        "Truce",
        participants={
            "FRANCE": ("u_target", False),
            "ENGLAND": ("u_ally", False),
            "TURKEY": ("u_loser", False),
        },
        ownership={"PAR": "FRANCE", "LON": "ENGLAND", "CON": "TURKEY"},
    )
    drawn.draw_powers = ["ENGLAND", "FRANCE"]
    summaries = {"mp_draw": drawn}

    stats, page = aggregate_career_stats_and_history("u_target", summaries, {})
    assert (stats.games_played, stats.solos, stats.draws) == (1, 0, 1)
    assert page.items[0].result == "Draw"

    loser, loser_page = aggregate_career_stats_and_history("u_loser", summaries, {})
    assert (loser.solos, loser.draws) == (0, 0)
    assert loser_page.items[0].result == "Survived"

    shared = build_shared_games("u_loser", "u_target", summaries)
    assert shared[0].outcome == "Draw"
    seen_by_ally = build_shared_games("u_ally", "u_loser", summaries)
    assert seen_by_ally[0].outcome.startswith("Draw: ")
