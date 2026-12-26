"""Pure career statistics, shared games, and paginated history aggregation for user profiles."""

from collections import Counter
from collections.abc import Mapping
from datetime import UTC, datetime

from domain.board import PowerId
from domain.game_record import PowerLine
from domain.game_state import GameParticipant, MultiplayerGameSummary
from domain.ids import DEFAULT_MAP_ID
from domain.profile import (
    CareerStats,
    HistoricalGameEntry,
    HistoricalGameResult,
    HistoricalGamesPage,
    SharedGameEntry,
)
from engine.game_over import is_game_over
from engine.topology.registry import get_topology
from security.secrecy import user_has_active_host_ban


def _when_ts(stamp: str | None) -> float:
    if not stamp:
        return 0.0
    try:
        parsed = datetime.fromisoformat(stamp.replace("Z", "+00:00"))
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=UTC)
        return parsed.timestamp()
    except ValueError:
        return 0.0


def _find_participant(
    summary: MultiplayerGameSummary, user_id: str
) -> tuple[GameParticipant | None, bool]:
    """Return `(participant, surrendered)` for `user_id` across active and surrendered seats."""
    active = next(
        (p for p in summary.participants.values() if p.user_id == user_id),
        None,
    )
    if active is not None:
        return active, bool(active.surrendered)
    former = next(
        (p for p in reversed(summary.surrendered_participants) if p.user_id == user_id),
        None,
    )
    if former is not None:
        return former, True
    return None, False


def build_shared_games(
    viewer_id: str | None,
    target_id: str,
    summaries: Mapping[str, MultiplayerGameSummary],
) -> list[SharedGameEntry]:
    """List lobby, active, and finished games where both viewer and target hold or held seats."""
    if not viewer_id or viewer_id == target_id:
        return []

    rows: list[tuple[tuple[int, float], SharedGameEntry]] = []
    for summary in summaries.values():
        if summary.is_sandbox or summary.is_draft:
            continue
        if (summary.is_private or summary.has_passcode) and user_has_active_host_ban(
            summary, viewer_id
        ):
            continue
        viewer_part, _ = _find_participant(summary, viewer_id)
        target_part, target_surrendered = _find_participant(summary, target_id)
        if viewer_part is None or target_part is None:
            continue

        outcome: str | None = None
        if summary.status == "completed" or is_game_over(summary):
            if target_surrendered:
                outcome = "Surrendered"
            elif summary.winner == target_part.power:
                outcome = "Solo"
            elif target_part.power in summary.draw_powers:
                outcome = "Draw"
            elif summary.winner is not None:
                outcome = f"{get_topology(summary.map_id).power_name(summary.winner)} Solo"
            elif summary.draw_powers:
                topo = get_topology(summary.map_id)
                outcome = "Draw: " + ", ".join(topo.power_name(p) for p in summary.draw_powers)
            else:
                outcome = "Completed"

        entry = SharedGameEntry(
            game_id=summary.game_id,
            name=summary.name,
            status=summary.status,
            season=summary.season,
            year=summary.year,
            phase=summary.phase,
            is_private=summary.is_private,
            viewer_power=viewer_part.power,
            target_power=target_part.power,
            winner=summary.winner,
            outcome=outcome,
            created_at=summary.created_at,
            completed_at=summary.completed_at,
        )
        is_completed = summary.status == "completed" or is_game_over(summary)
        sort_ts = _when_ts(
            summary.completed_at if is_completed else (summary.last_moved_at or summary.created_at)
        )
        rows.append(((1 if is_completed else 0, -sort_ts), entry))

    rows.sort(key=lambda item: item[0])
    return [entry for _, entry in rows]


def _fallback_sc_count(summary: MultiplayerGameSummary, power: PowerId) -> int:
    if not summary.board:
        return 0
    return sum(1 for owner in summary.board.ownership.values() if owner == power)


def aggregate_career_stats_and_history(
    target_id: str,
    summaries: Mapping[str, MultiplayerGameSummary],
    lines_by_game: Mapping[str, Mapping[PowerId, PowerLine] | None],
    *,
    viewer_id: str | None = None,
    is_self: bool = False,
    page: int = 1,
    page_size: int = 10,
) -> tuple[CareerStats, HistoricalGamesPage]:
    """Compute career stats across completed games and return privacy-filtered paginated history.

    `lines_by_game` holds each finished game's per-power lines (from its stored record); a game
    missing from it counts as played, with its final centres read from the summary's board."""
    games_played = 0
    solos = 0
    draws = 0
    survived_games = 0
    units_created = 0
    units_destroyed = 0
    foreign_supports_given = 0
    foreign_supports_received = 0
    power_counts: Counter[PowerId] = Counter()
    power_wins: Counter[PowerId] = Counter()

    history_rows: list[tuple[float, HistoricalGameEntry]] = []

    for gid, summary in summaries.items():
        if summary.is_sandbox or summary.is_draft:
            continue
        if summary.status != "completed" and not is_game_over(summary):
            continue

        target_part, target_surrendered = _find_participant(summary, target_id)
        if target_part is None:
            continue

        pwr = target_part.power
        games_played += 1
        power_counts[pwr] += 1
        if not target_surrendered:
            if summary.winner == pwr:
                solos += 1
                power_wins[pwr] += 1
            elif pwr in summary.draw_powers:
                draws += 1

        game_lines = lines_by_game.get(gid)
        line = game_lines.get(pwr) if game_lines else None
        if line is not None:
            final_scs = line.final_scs
            if not target_surrendered:
                units_created += line.units_built
                units_destroyed += line.units_destroyed
                foreign_supports_given += line.supports_given
                foreign_supports_received += line.supports_received
        else:
            final_scs = _fallback_sc_count(summary, pwr)

        if final_scs >= 1 and not target_surrendered:
            survived_games += 1

        result: HistoricalGameResult
        if target_surrendered:
            result = "Surrendered"
        elif summary.winner == pwr:
            result = "Solo"
        elif pwr in summary.draw_powers:
            result = "Draw"
        elif final_scs == 0:
            result = "Eliminated"
        else:
            result = "Survived"

        private_match = summary.is_private or summary.has_passcode
        viewer_banned = bool(
            private_match and viewer_id and user_has_active_host_ban(summary, viewer_id)
        )
        viewer_in_game = bool(
            viewer_id and _find_participant(summary, viewer_id)[0] is not None and not viewer_banned
        )
        if not private_match or (not viewer_banned and (is_self or viewer_in_game)):
            entry = HistoricalGameEntry(
                game_id=summary.game_id,
                name=summary.name,
                map_name=get_topology(summary.map_id).manifest.name,
                power=pwr,
                final_sc_count=final_scs,
                result=result,
                winner=summary.winner,
                season=summary.season,
                year=summary.year,
                completed_at=summary.completed_at,
                created_at=summary.created_at,
            )
            sort_ts = _when_ts(summary.completed_at or summary.last_moved_at or summary.created_at)
            history_rows.append((-sort_ts, entry))

    favorite_nation: PowerId | None = None
    favorite_nation_games = 0
    if power_counts:
        power_order = list(get_topology(DEFAULT_MAP_ID).powers)
        favorite_nation = max(
            power_counts.keys(),
            key=lambda p: (
                power_counts[p],
                power_wins[p],
                -(power_order.index(p) if p in power_order else len(power_order)),
            ),
        )
        favorite_nation_games = power_counts[favorite_nation]

    win_rate = round(100.0 * (solos + draws) / games_played, 1) if games_played > 0 else 0.0
    survival_rate = round(100.0 * survived_games / games_played, 1) if games_played > 0 else 0.0

    stats = CareerStats(
        games_played=games_played,
        solos=solos,
        draws=draws,
        win_rate=win_rate,
        survived_games=survived_games,
        survival_rate=survival_rate,
        units_created=units_created,
        units_destroyed=units_destroyed,
        foreign_supports_given=foreign_supports_given,
        foreign_supports_received=foreign_supports_received,
        favorite_nation=favorite_nation,
        favorite_nation_games=favorite_nation_games,
    )

    history_rows.sort(key=lambda item: (item[0], item[1].game_id))
    all_entries = [entry for _, entry in history_rows]
    start = (page - 1) * page_size
    return stats, HistoricalGamesPage(
        items=all_entries[start : start + page_size],
        total=len(all_entries),
        page=page,
        page_size=page_size,
    )
