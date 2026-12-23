"""Unit tests for the public Statistics page's sums and shaping (`engine/global_stats.py`)."""

from domain.game_record import GameRecord, PowerRecord
from domain.global_stats import GlobalSums
from domain.stats import CampaignStatsResponse
from engine.global_stats import (
    MIN_GAMES,
    OPENINGS_MIN_GAMES,
    TOP_MOVES,
    shape_global_stats,
    sum_records,
)
from engine.openings_index import opening_book

MAP_ID = "europe_1901"
POWERS = ["AUSTRIA", "ENGLAND", "FRANCE", "GERMANY", "ITALY", "RUSSIA", "TURKEY"]
ENGLAND_NORTHERN = "A LVP - YOR;F EDI - NWG;F LON - NTH"


def _record(
    n: int,
    *,
    winner: str = "FRANCE",
    end_year: int = 1907,
    england_opening: str = ENGLAND_NORTHERN,
    province_stats: dict[str, list[int]] | None = None,
) -> GameRecord:
    powers = []
    for p in POWERS:
        outcome = "solo" if p == winner else ("eliminated" if p == "AUSTRIA" else "survived")
        powers.append(
            PowerRecord(
                power=p,
                outcome=outcome,
                seated=True,
                final_scs=18 if p == winner else (0 if p == "AUSTRIA" else 2),
                peak_scs=18 if p == winner else 5,
                scs_captured=3,
                orders_total=10,
                eliminated_year=1905 if p == "AUSTRIA" else None,
                opening_orders=england_opening if p == "ENGLAND" else "",
                move_counts={"S|A PAR - BUR": 1, "F|A BUR - MUN": 2} if p == "FRANCE" else {},
                support_to={"ENGLAND": 2} if p == "FRANCE" else {},
                attacks_on={"GERMANY": 1} if p == "FRANCE" else {},
            )
        )
    return GameRecord(
        room_code=f"mp_game{n}",
        map_id=MAP_ID,
        winner=winner,
        seat_count=7,
        phase_count=20,
        movement_turns=12,
        start_year=1901,
        end_year=end_year,
        end_season="Fall",
        completed_at="2026-12-05T12:00:00+00:00",
        province_stats=province_stats if province_stats is not None else {"BUR": [2, 1, 0]},
        ledger=CampaignStatsResponse(game_id=f"mp_game{n}"),
        powers=powers,
    )


def test_sum_records_adds_up_totals_powers_and_jsonb_maps():
    sums = sum_records([_record(1), _record(2, end_year=1909)])

    assert sums.totals.games == 2
    assert sums.totals.phases == 40
    assert sums.totals.movement_turns == 24
    assert sums.totals.years == 6 + 8
    assert sums.totals.orders == 2 * 7 * 10

    france = next(p for p in sums.powers if p.power == "FRANCE")
    assert (france.games, france.solos, france.final_scs, france.years) == (2, 2, 36, 14)
    austria = next(p for p in sums.powers if p.power == "AUSTRIA")
    assert (austria.eliminated, austria.eliminated_years, austria.eliminated_count) == (
        2,
        3810,
        2,
    )

    [opening] = sums.openings
    assert (opening.power, opening.orders, opening.games) == ("ENGLAND", ENGLAND_NORTHERN, 2)
    moves = {m.move: (m.count, m.games) for m in sums.moves}
    assert moves == {"F|A BUR - MUN": (4, 2), "S|A PAR - BUR": (2, 2)}
    [bur] = sums.provinces
    assert (bur.bounces, bur.captures, bur.dislodgements, bur.games) == (4, 2, 0, 2)
    assert [(s.from_power, s.to_power, s.count) for s in sums.supports] == [
        ("FRANCE", "ENGLAND", 4)
    ]
    assert [(a.from_power, a.to_power, a.count) for a in sums.attacks] == [("FRANCE", "GERMANY", 2)]


def test_sum_records_round_trips_through_the_sql_shape():
    sums = sum_records([_record(1)])
    assert GlobalSums.model_validate(sums.model_dump(mode="json")) == sums


def test_below_the_floor_nothing_but_the_count_is_shown():
    page = shape_global_stats(sum_records([_record(1), _record(2)]), MAP_ID)

    assert page.games == 2
    assert page.min_games == MIN_GAMES == 3
    assert page.totals is None
    assert page.countries == []
    assert page.common_moves == []
    assert page.hot_spots.bounces == []
    assert page.alliances.supports == []
    assert page.openings is None
    assert page.openings_progress.games_logged == 2


def test_rates_and_averages():
    records = [_record(1), _record(2), _record(3, winner="ENGLAND", end_year=1910)]
    page = shape_global_stats(sum_records(records), MAP_ID)

    assert page.totals is not None
    assert page.totals.avg_years == round((6 + 6 + 9) / 3, 2)
    france = next(c for c in page.countries if c.power == "FRANCE")
    assert france.games == 3
    assert france.win_rate == round(2 / 3, 4)
    assert france.survival_rate == 1.0
    assert france.elimination_rate == 0.0
    assert france.avg_final_scs == round((18 + 18 + 2) / 3, 2)
    assert france.avg_eliminated_year is None
    austria = next(c for c in page.countries if c.power == "AUSTRIA")
    assert austria.elimination_rate == 1.0
    assert austria.avg_eliminated_year == 1905.0

    spring = next(m for m in page.common_moves if m.power == "FRANCE" and m.season == "S")
    assert [(r.order, r.count, r.games) for r in spring.moves] == [("A PAR - BUR", 3, 3)]
    assert [(r.province, r.count) for r in page.hot_spots.bounces] == [("BUR", 6)]
    assert [(r.province, r.count) for r in page.hot_spots.captures] == [("BUR", 3)]
    assert page.hot_spots.dislodgements == []
    [support] = page.alliances.supports
    assert (support.from_power, support.to_power, support.count, support.per_game) == (
        "FRANCE",
        "ENGLAND",
        6,
        2.0,
    )


def test_rows_from_fewer_than_three_games_are_hidden():
    # BUR shows up in three games, KIE in only two.
    records = [
        _record(1, province_stats={"BUR": [1, 0, 0], "KIE": [5, 0, 0]}),
        _record(2, province_stats={"BUR": [1, 0, 0], "KIE": [5, 0, 0]}),
        _record(3, province_stats={"BUR": [1, 0, 0]}),
    ]
    page = shape_global_stats(sum_records(records), MAP_ID)
    assert [r.province for r in page.hot_spots.bounces] == ["BUR"]


def test_common_moves_keep_the_top_few_per_power_and_season():
    sums = sum_records([_record(n) for n in range(3)])
    sums.moves.extend(
        sums.moves[0].model_copy(update={"move": f"S|A X{i} - Y", "count": 100 + i, "games": 3})
        for i in range(TOP_MOVES + 2)
    )
    page = shape_global_stats(sums, MAP_ID)
    spring = next(m for m in page.common_moves if m.power == "FRANCE" and m.season == "S")
    assert len(spring.moves) == TOP_MOVES
    assert spring.moves[0].order == f"A X{TOP_MOVES + 1} - Y"


def test_openings_stay_hidden_until_the_gate():
    sums = sum_records([_record(n) for n in range(3)])
    sums.totals.games = OPENINGS_MIN_GAMES - 1
    page = shape_global_stats(sums, MAP_ID)
    assert page.openings is None
    assert page.openings_progress.games_logged == OPENINGS_MIN_GAMES - 1
    assert page.openings_progress.games_needed == OPENINGS_MIN_GAMES == 300

    sums.totals.games = OPENINGS_MIN_GAMES
    page = shape_global_stats(sums, MAP_ID)
    assert page.openings is not None
    [england] = page.openings
    assert england.names == ["Northern Opening, Yorkshire Variation"]
    assert england.orders == ENGLAND_NORTHERN.split(";")
    assert england.games == 3
    assert england.play_rate == 1.0


def test_openings_name_every_book_opening_that_shares_the_orders():
    by_orders: dict[tuple[str, frozenset[str]], list[str]] = {}
    for power, orders, name in opening_book(MAP_ID):
        by_orders.setdefault((power, orders), []).append(name)
    (power, orders), names = next((k, v) for k, v in by_orders.items() if len(v) > 1)
    joined = ";".join(sorted(orders))

    sums = sum_records([_record(n) for n in range(3)])
    sums.totals.games = OPENINGS_MIN_GAMES
    sums.openings = [
        sums.openings[0].model_copy(update={"power": power, "orders": joined, "games": 3})
    ]
    page = shape_global_stats(sums, MAP_ID)
    assert page.openings is not None
    [row] = page.openings
    assert row.names == sorted(names)
    assert len(row.names) > 1


def test_the_page_names_no_game_or_player():
    page = shape_global_stats(sum_records([_record(n) for n in range(3)]), MAP_ID)
    text = page.model_dump_json()
    assert "mp_game" not in text
    assert "room_code" not in text


def test_heatmap_gives_every_province_past_the_floor_all_three_counts():
    # BUR shows up in three games, KIE in only two, so only BUR is drawn.
    records = [
        _record(1, province_stats={"BUR": [1, 2, 0], "KIE": [5, 0, 0]}),
        _record(2, province_stats={"BUR": [1, 0, 1], "KIE": [5, 0, 0]}),
        _record(3, province_stats={"BUR": [0, 1, 0]}),
    ]
    page = shape_global_stats(sum_records(records), MAP_ID)
    assert [h.model_dump() for h in page.heatmap] == [
        {"province": "BUR", "bounces": 2, "captures": 3, "dislodgements": 1, "games": 3}
    ]


def test_heatmap_is_empty_below_the_page_floor():
    page = shape_global_stats(sum_records([_record(1), _record(2)]), MAP_ID)
    assert page.heatmap == []


def test_heatmap_is_the_same_from_postgres_sums_and_from_memory():
    records = [_record(n, province_stats={"BUR": [1, 0, 0], "MUN": [0, 1, 2]}) for n in range(4)]
    memory = sum_records(records)
    # What `load_global_sums` hands over: the SQL function's JSON, validated.
    postgres = GlobalSums.model_validate(memory.model_dump(mode="json"))
    assert (
        shape_global_stats(postgres, MAP_ID).heatmap == shape_global_stats(memory, MAP_ID).heatmap
    )
    assert [h.province for h in shape_global_stats(memory, MAP_ID).heatmap] == ["BUR", "MUN"]
