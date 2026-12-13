"""Build the War Ledger and a finished game's statistics record in one pass over its history."""

from datetime import UTC, datetime

from domain.board import PowerId
from domain.game_record import GameRecord, PowerLine, PowerOutcome, PowerRecord
from domain.game_state import GameState, MultiplayerGameSummary
from domain.press import PressMessage
from domain.stats import CampaignStatsResponse, PowerStats
from engine.game_over import is_game_over
from engine.setup_turn import is_setup_turn
from engine.stats import compute_anonymous_stats, with_names_and_press
from engine.stats_extras import GameFactsCollector
from engine.topology.registry import get_topology

MATCH_PREFIX = "mp_"
BOT_USER_PREFIX = "bot_"


def is_stats_eligible(game_id: str, summary: MultiplayerGameSummary | None) -> bool:
    """Whether a game counts toward the global statistics: a finished (won or drawn) multiplayer match played by
    people. Sandboxes, drafts, dev seeds and bot games never do."""
    if summary is None or not game_id.startswith(MATCH_PREFIX):
        return False
    if summary.is_sandbox or summary.is_draft or not is_game_over(summary):
        return False
    all_parts = [*summary.participants.values(), *summary.surrendered_participants]
    return not any(p.user_id.startswith(BOT_USER_PREFIX) for p in all_parts)


def compute_ledger_and_facts(
    history: list[GameState], game: GameState
) -> tuple[CampaignStatsResponse, GameFactsCollector]:
    """The anonymous War Ledger, with its openings and hot provinces filled in, and the side
    facts gathered on the way. Adjudicates each resolved phase exactly once."""
    topo = get_topology(game.map_id)
    history = played_history(history, game)
    first = history[0] if history else game
    collector = GameFactsCollector(list(topo.powers), first.season, first.year)
    ledger = compute_anonymous_stats(history, game, collector=collector)
    if game.rules.chooses_starting_forces():
        # Players picked their own starting units (#293), so the first moves are no book opening.
        for facts in collector.facts.values():
            facts.opening_orders = []
            facts.fall_orders = []
    else:
        ledger.openings = collector.openings(game.map_id)
    ledger.hot_provinces = collector.hot_provinces()
    return ledger, collector


def played_history(history: list[GameState], game: GameState) -> list[GameState]:
    """The resolved phases the statistics count: a Setup turn (#293) only places the starting
    units, so its builds are neither units built nor the game's first year."""
    topo = get_topology(game.map_id)
    return [s for s in history if not is_setup_turn(s.season, s.year, s.phase, topo)]


def compute_full_ledger(
    history: list[GameState],
    game: GameState,
    player_names: dict[PowerId, str] | None = None,
    press_messages: list[PressMessage] | None = None,
) -> CampaignStatsResponse:
    """The War Ledger as a game's players see it: names set and press counted."""
    ledger, _ = compute_ledger_and_facts(history, game)
    return with_names_and_press(ledger, game, player_names, press_messages)


def _outcome(ps: PowerStats, winner: PowerId | None) -> PowerOutcome:
    """A power's line in the record. A draw's members are "survived": the game's own `outcome`
    says it was a draw, and nobody in it soloed."""
    if ps.power == winner:
        return "solo"
    if ps.is_eliminated:
        return "eliminated"
    if ps.is_surrendered:
        return "surrendered"
    return "survived"


def power_lines_from_ledger(
    ledger: CampaignStatsResponse, winner: PowerId | None
) -> dict[PowerId, PowerLine]:
    """The career-stats lines of a ledger, as a stored record would hold them. For a game with
    no stored record yet."""
    return {
        power: PowerLine(
            power=power,
            outcome=_outcome(ps, winner),
            final_scs=ps.current_scs,
            peak_scs=ps.peak_scs,
            scs_captured=ps.scs_captured,
            units_built=ps.units_built,
            units_destroyed=ps.units_destroyed,
            enemies_dislodged=ps.enemies_dislodged,
            supports_given=ps.foreign_supports_given,
            supports_received=ps.foreign_supports_received,
        )
        for power, ps in ledger.powers.items()
    }


def _nonzero(row: dict[PowerId, int], power: PowerId) -> dict[PowerId, int]:
    return {q: n for q, n in row.items() if n and q != power}


def build_game_record(
    history: list[GameState],
    game: GameState,
    summary: MultiplayerGameSummary,
) -> GameRecord:
    """A finished game's statistics record, its anonymous ledger included."""
    ledger, collector = compute_ledger_and_facts(history, game)
    history = played_history(history, game)
    seated = {p.power for p in summary.participants.values()} | {
        p.power for p in summary.surrendered_participants
    }
    played = [s for s in history if s.phase != "Admin"]
    last = played[-1] if played else game
    first = history[0] if history else game

    powers: list[PowerRecord] = []
    for power, ps in ledger.powers.items():
        facts = collector.facts[power]
        powers.append(
            PowerRecord(
                power=power,
                outcome=_outcome(ps, game.winner),
                seated=power in seated,
                final_scs=ps.current_scs,
                peak_scs=ps.peak_scs,
                scs_captured=ps.scs_captured,
                scs_lost=ps.scs_lost,
                units_built=ps.units_built,
                units_destroyed=ps.units_destroyed,
                enemies_dislodged=ps.enemies_dislodged,
                supports_given=ps.foreign_supports_given,
                supports_received=ps.foreign_supports_received,
                moves_succeeded=ps.moves_succeeded,
                moves_bounced=ps.moves_bounced,
                orders_total=facts.orders_total,
                orders_explicit=facts.orders_explicit,
                eliminated_year=facts.eliminated_year if ps.is_eliminated else None,
                opening_orders=";".join(facts.opening_orders),
                fall_orders=";".join(facts.fall_orders),
                move_counts=dict(facts.move_counts),
                support_to=_nonzero(ledger.support_matrix.get(power, {}), power),
                attacks_on=_nonzero(ledger.attack_matrix.get(power, {}), power),
            )
        )

    return GameRecord(
        room_code=game.game_id,
        map_id=game.map_id,
        is_private=summary.is_private,
        outcome="draw" if game.draw_powers else "solo",
        winner=game.winner,
        seat_count=len(seated),
        phase_count=len(history),
        movement_turns=collector.movement_turns,
        start_year=first.year,
        end_year=last.year,
        end_season=last.season,
        completed_at=summary.completed_at or datetime.now(UTC).isoformat(),
        province_stats={p: v for p, v in collector.provinces.items() if any(v)},
        ledger=ledger,
        powers=powers,
    )
