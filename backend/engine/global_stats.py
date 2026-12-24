"""Turn stored game records into the public Statistics page.

`sum_records` adds records up into the same `GlobalSums` the `global_game_stats` SQL function
returns, for when persistence is off. `shape_global_stats` turns either into rates and top-N
lists. Any row built from fewer than `MIN_GAMES` games is left out, so no single private game
can be picked out of the page.
"""

from collections import defaultdict
from collections.abc import Iterable

from domain.game_record import GameRecord
from domain.global_stats import (
    Alliances,
    CountryResultRow,
    GlobalStatsResponse,
    GlobalSums,
    GlobalTotals,
    HotSpots,
    MoveRow,
    MoveSums,
    OpeningRow,
    OpeningsProgress,
    OpeningSums,
    PairRow,
    PairSums,
    PowerSeasonMoves,
    PowerSums,
    ProvinceHeat,
    ProvinceRow,
    ProvinceSums,
    SumTotals,
)
from engine.openings_index import opening_book, opening_names

MIN_GAMES = 3
OPENINGS_MIN_GAMES = 300
TOP_MOVES = 5
TOP_PROVINCES = 10
TOP_OPENINGS = 5


def sum_records(records: Iterable[GameRecord]) -> GlobalSums:
    """The sums `global_game_stats` would return for these records."""
    totals = SumTotals()
    powers: dict[str, PowerSums] = {}
    openings: dict[tuple[str, str], OpeningSums] = {}
    moves: dict[tuple[str, str], MoveSums] = {}
    provinces: dict[str, ProvinceSums] = {}
    pairs: dict[str, dict[tuple[str, str], PairSums]] = {"supports": {}, "attacks": {}}

    for record in records:
        years = record.end_year - record.start_year
        totals.games += 1
        totals.phases += record.phase_count
        totals.movement_turns += record.movement_turns
        totals.years += years
        for province, (bounces, captures, dislodgements) in record.province_stats.items():
            row = provinces.setdefault(province, ProvinceSums(province=province))
            row.bounces += bounces
            row.captures += captures
            row.dislodgements += dislodgements
            row.games += 1
        for p in record.powers:
            totals.orders += p.orders_total
            ps = powers.setdefault(p.power, PowerSums(power=p.power))
            ps.games += 1
            ps.solos += p.outcome == "solo"
            ps.survived += p.outcome == "survived"
            ps.eliminated += p.outcome == "eliminated"
            ps.surrendered += p.outcome == "surrendered"
            ps.final_scs += p.final_scs
            ps.peak_scs += p.peak_scs
            ps.scs_captured += p.scs_captured
            ps.years += years
            if p.eliminated_year is not None:
                ps.eliminated_years += p.eliminated_year
                ps.eliminated_count += 1
            if p.opening_orders:
                key = (p.power, p.opening_orders)
                op = openings.setdefault(key, OpeningSums(power=p.power, orders=p.opening_orders))
                op.games += 1
                op.solos += p.outcome == "solo"
                op.final_scs += p.final_scs
            for move, n in p.move_counts.items():
                mv = moves.setdefault((p.power, move), MoveSums(power=p.power, move=move))
                mv.count += n
                mv.games += 1
            for kind, row_counts in (("supports", p.support_to), ("attacks", p.attacks_on)):
                for other, n in row_counts.items():
                    pair = pairs[kind].setdefault(
                        (p.power, other), PairSums(from_power=p.power, to_power=other)
                    )
                    pair.count += n
                    pair.games += 1

    return GlobalSums(
        totals=totals,
        powers=[powers[k] for k in sorted(powers)],
        openings=[openings[k] for k in sorted(openings)],
        moves=[moves[k] for k in sorted(moves)],
        provinces=[provinces[k] for k in sorted(provinces)],
        supports=[pairs["supports"][k] for k in sorted(pairs["supports"])],
        attacks=[pairs["attacks"][k] for k in sorted(pairs["attacks"])],
    )


def _rate(part: int, whole: int) -> float:
    return round(part / whole, 4) if whole else 0.0


def _avg(total: int, n: int) -> float:
    return round(total / n, 2) if n else 0.0


def _countries(rows: list[PowerSums]) -> list[CountryResultRow]:
    return [
        CountryResultRow(
            power=p.power,
            games=p.games,
            win_rate=_rate(p.solos, p.games),
            survival_rate=_rate(p.solos + p.survived, p.games),
            elimination_rate=_rate(p.eliminated, p.games),
            surrender_rate=_rate(p.surrendered, p.games),
            avg_final_scs=_avg(p.final_scs, p.games),
            avg_peak_scs=_avg(p.peak_scs, p.games),
            avg_scs_captured=_avg(p.scs_captured, p.games),
            avg_game_years=_avg(p.years, p.games),
            avg_eliminated_year=(
                _avg(p.eliminated_years, p.eliminated_count) if p.eliminated_count else None
            ),
        )
        for p in rows
        if p.games >= MIN_GAMES
    ]


def _common_moves(rows: list[MoveSums]) -> list[PowerSeasonMoves]:
    grouped: dict[tuple[str, str], list[MoveRow]] = defaultdict(list)
    for m in rows:
        if m.games < MIN_GAMES or m.count <= 0:
            continue
        season, _, order = m.move.partition("|")
        if not order:
            continue
        grouped[(m.power, season)].append(MoveRow(order=order, count=m.count, games=m.games))
    out = []
    for (power, season), moves in sorted(grouped.items()):
        moves.sort(key=lambda r: (-r.count, -r.games, r.order))
        out.append(PowerSeasonMoves(power=power, season=season, moves=moves[:TOP_MOVES]))
    return out


def _top_provinces(rows: list[ProvinceSums], field: str) -> list[ProvinceRow]:
    picked = [
        ProvinceRow(province=p.province, count=getattr(p, field), games=p.games)
        for p in rows
        if p.games >= MIN_GAMES and getattr(p, field) > 0
    ]
    picked.sort(key=lambda r: (-r.count, -r.games, r.province))
    return picked[:TOP_PROVINCES]


def _heatmap(rows: list[ProvinceSums]) -> list[ProvinceHeat]:
    """Every province's three counts, for those with at least `MIN_GAMES` games behind them."""
    return [
        ProvinceHeat(
            province=p.province,
            bounces=p.bounces,
            captures=p.captures,
            dislodgements=p.dislodgements,
            games=p.games,
        )
        for p in sorted(rows, key=lambda r: r.province)
        if p.games >= MIN_GAMES
    ]


def _pairs(rows: list[PairSums], games: int) -> list[PairRow]:
    return [
        PairRow(
            from_power=p.from_power,
            to_power=p.to_power,
            count=p.count,
            games=p.games,
            per_game=_avg(p.count, games),
        )
        for p in rows
        if p.games >= MIN_GAMES and p.count > 0 and p.from_power != p.to_power
    ]


def _openings(
    rows: list[OpeningSums], powers: dict[str, PowerSums], map_id: str
) -> list[OpeningRow]:
    by_power: dict[str, list[OpeningRow]] = defaultdict(list)
    book = opening_book(map_id)
    for o in rows:
        if o.games < MIN_GAMES:
            continue
        orders = [line for line in o.orders.split(";") if line]
        power_games = powers[o.power].games if o.power in powers else o.games
        by_power[o.power].append(
            OpeningRow(
                power=o.power,
                orders=orders,
                names=opening_names(book, o.power, orders),
                games=o.games,
                play_rate=_rate(o.games, power_games),
                win_rate=_rate(o.solos, o.games),
                avg_final_scs=_avg(o.final_scs, o.games),
            )
        )
    out: list[OpeningRow] = []
    for power in sorted(by_power):
        ranked = sorted(by_power[power], key=lambda r: (-r.games, -r.win_rate, r.orders))
        out.extend(ranked[:TOP_OPENINGS])
    return out


def shape_global_stats(sums: GlobalSums, map_id: str) -> GlobalStatsResponse:
    """The page: rates and top-N lists from the raw sums, rows under `MIN_GAMES` left out."""
    games = sums.totals.games
    progress = OpeningsProgress(games_logged=games, games_needed=OPENINGS_MIN_GAMES)
    if games < MIN_GAMES:
        return GlobalStatsResponse(
            map_id=map_id, games=games, min_games=MIN_GAMES, openings_progress=progress
        )
    t = sums.totals
    powers = {p.power: p for p in sums.powers}
    return GlobalStatsResponse(
        map_id=map_id,
        games=games,
        min_games=MIN_GAMES,
        totals=GlobalTotals(
            games=games,
            avg_phases=_avg(t.phases, games),
            avg_movement_turns=_avg(t.movement_turns, games),
            avg_years=_avg(t.years, games),
            orders=t.orders,
        ),
        countries=_countries(sums.powers),
        common_moves=_common_moves(sums.moves),
        hot_spots=HotSpots(
            bounces=_top_provinces(sums.provinces, "bounces"),
            captures=_top_provinces(sums.provinces, "captures"),
            dislodgements=_top_provinces(sums.provinces, "dislodgements"),
        ),
        heatmap=_heatmap(sums.provinces),
        alliances=Alliances(
            supports=_pairs(sums.supports, games), attacks=_pairs(sums.attacks, games)
        ),
        openings=(
            _openings(sums.openings, powers, map_id) if games >= OPENINGS_MIN_GAMES else None
        ),
        openings_progress=progress,
    )
