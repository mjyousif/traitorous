"""Unit tests for the pure War Ledger statistics engine (`engine/stats.py`)."""

from domain.board import PowerId, Unit, UnitType
from domain.game_state import GameState
from domain.orders import Order, OrderType
from engine.adjudicator.resolver import adjudicate_turn
from engine.stats import compute_campaign_stats


def _state(
    *,
    season: str = "Spring",
    year: int = 1901,
    phase: str = "Movement",
    units: list[Unit] | None = None,
    orders: dict[str, Order] | None = None,
    ownership: dict[str, PowerId] | None = None,
    builds: dict | None = None,
    retreats: dict | None = None,
    surrendered_powers: list[PowerId] | None = None,
    winner: PowerId | None = None,
    draw_powers: list[PowerId] | None = None,
) -> GameState:
    return GameState(
        game_id="test_stats",
        season=season,
        year=year,
        phase=phase,
        units=units or [],
        orders=orders or {},
        ownership=ownership or {},
        builds=builds,
        retreats=retreats,
        surrendered_powers=surrendered_powers or [],
        winner=winner,
        draw_powers=draw_powers or [],
    )


def test_movement_moves_self_bounce_support_cut_and_foreign_support():
    units = [
        # France self-bounces in BUR
        Unit(id="FRA_A_PAR", power="FRANCE", unit_type=UnitType.ARMY, province="PAR"),
        Unit(id="FRA_A_MAR", power="FRANCE", unit_type=UnitType.ARMY, province="MAR"),
        # England supports Germany's move MUN -> SIL
        Unit(id="GER_A_MUN", power="GERMANY", unit_type=UnitType.ARMY, province="MUN"),
        Unit(id="ENG_A_PRU", power="ENGLAND", unit_type=UnitType.ARMY, province="PRU"),
        # Austria cuts Italy's foreign support of Germany (BOH borders SIL and GAL)
        Unit(id="ITA_A_BOH", power="ITALY", unit_type=UnitType.ARMY, province="BOH"),
        Unit(id="AUS_A_GAL", power="AUSTRIA", unit_type=UnitType.ARMY, province="GAL"),
    ]
    ownership = {
        "PAR": "FRANCE",
        "MAR": "FRANCE",
        "MUN": "GERMANY",
        "LON": "ENGLAND",
        "ROM": "ITALY",
        "TRI": "AUSTRIA",
    }
    orders = {
        "FRA_A_PAR": Order(
            unit_id="FRA_A_PAR",
            power="FRANCE",
            unit_type=UnitType.ARMY,
            origin="PAR",
            order_type=OrderType.MOVE,
            target="BUR",
            is_explicit=True,
        ),
        "FRA_A_MAR": Order(
            unit_id="FRA_A_MAR",
            power="FRANCE",
            unit_type=UnitType.ARMY,
            origin="MAR",
            order_type=OrderType.MOVE,
            target="BUR",
            is_explicit=True,
        ),
        "GER_A_MUN": Order(
            unit_id="GER_A_MUN",
            power="GERMANY",
            unit_type=UnitType.ARMY,
            origin="MUN",
            order_type=OrderType.MOVE,
            target="SIL",
            is_explicit=True,
        ),
        "ENG_A_PRU": Order(
            unit_id="ENG_A_PRU",
            power="ENGLAND",
            unit_type=UnitType.ARMY,
            origin="PRU",
            order_type=OrderType.SUPPORT,
            aux_unit_origin="MUN",
            target="SIL",
            is_explicit=True,
        ),
        "ITA_A_BOH": Order(
            unit_id="ITA_A_BOH",
            power="ITALY",
            unit_type=UnitType.ARMY,
            origin="BOH",
            order_type=OrderType.SUPPORT,
            aux_unit_origin="MUN",
            target="SIL",
            is_explicit=True,
        ),
        "AUS_A_GAL": Order(
            unit_id="AUS_A_GAL",
            power="AUSTRIA",
            unit_type=UnitType.ARMY,
            origin="GAL",
            order_type=OrderType.MOVE,
            target="BOH",
            is_explicit=True,
        ),
    }

    snap = _state(units=units, orders=orders, ownership=ownership)
    res = adjudicate_turn(snap.units, snap.orders, snap.ownership, "Spring", 1901, "Movement")
    current = _state(
        season="Fall",
        year=1901,
        phase="Movement",
        units=res.new_units,
        ownership=res.new_ownership,
    )

    ledger = compute_campaign_stats([snap], current, player_names={"FRANCE": "Alice"})
    assert ledger.turns_resolved == 1

    fra = ledger.powers["FRANCE"]
    assert fra.player_name == "Alice"
    assert fra.moves_bounced == 2
    assert fra.moves_succeeded == 0
    assert fra.move_success_rate == 0.0
    assert fra.self_bounces == 1

    eng = ledger.powers["ENGLAND"]
    assert eng.foreign_supports_given == 1
    assert eng.foreign_supports_effective == 1
    assert ledger.support_matrix["ENGLAND"]["GERMANY"] == 1

    ita = ledger.powers["ITALY"]
    assert ita.foreign_supports_given == 1
    assert ita.foreign_supports_effective == 0

    ger = ledger.powers["GERMANY"]
    assert ger.foreign_supports_received == 2
    assert ger.moves_succeeded == 1
    assert ger.move_success_rate == 100.0

    aus = ledger.powers["AUSTRIA"]
    assert aus.supports_cut == 1
    assert ledger.attack_matrix["AUSTRIA"]["ITALY"] == 1


def test_foreign_convoy_dislodgement_and_retreat_lifecycle():
    # Movement: England convoys France A YOR -> NWY; Germany dislodges Austria A BOH (with retreat to GAL)
    # and France dislodges Italy A VEN (with zero retreat options -> immediate destruction).
    units = [
        Unit(id="ENG_F_NTH", power="ENGLAND", unit_type=UnitType.FLEET, province="NTH"),
        Unit(id="FRA_A_YOR", power="FRANCE", unit_type=UnitType.ARMY, province="YOR"),
        Unit(id="GER_A_MUN", power="GERMANY", unit_type=UnitType.ARMY, province="MUN"),
        Unit(id="GER_A_SIL", power="GERMANY", unit_type=UnitType.ARMY, province="SIL"),
        Unit(id="AUS_A_BOH", power="AUSTRIA", unit_type=UnitType.ARMY, province="BOH"),
        Unit(id="FRA_A_TYR", power="FRANCE", unit_type=UnitType.ARMY, province="TYR"),
        Unit(id="FRA_A_PIE", power="FRANCE", unit_type=UnitType.ARMY, province="PIE"),
        Unit(id="FRA_F_ADR", power="FRANCE", unit_type=UnitType.FLEET, province="ADR"),
        Unit(id="FRA_A_ROM", power="FRANCE", unit_type=UnitType.ARMY, province="ROM"),
        Unit(id="FRA_A_TRI", power="FRANCE", unit_type=UnitType.ARMY, province="TRI"),
        Unit(id="FRA_A_APU", power="FRANCE", unit_type=UnitType.ARMY, province="APU"),
        Unit(id="FRA_A_TUS", power="FRANCE", unit_type=UnitType.ARMY, province="TUS"),
        Unit(id="ITA_A_VEN", power="ITALY", unit_type=UnitType.ARMY, province="VEN"),
    ]
    ownership = {
        "LON": "ENGLAND",
        "PAR": "FRANCE",
        "MUN": "GERMANY",
        "VIE": "AUSTRIA",
        "VEN": "ITALY",
    }
    move_orders = {
        "ENG_F_NTH": Order(
            unit_id="ENG_F_NTH",
            power="ENGLAND",
            unit_type=UnitType.FLEET,
            origin="NTH",
            order_type=OrderType.CONVOY,
            aux_unit_origin="YOR",
            target="NWY",
            is_explicit=True,
        ),
        "FRA_A_YOR": Order(
            unit_id="FRA_A_YOR",
            power="FRANCE",
            unit_type=UnitType.ARMY,
            origin="YOR",
            order_type=OrderType.MOVE,
            target="NWY",
            via_convoy=True,
            is_explicit=True,
        ),
        "GER_A_MUN": Order(
            unit_id="GER_A_MUN",
            power="GERMANY",
            unit_type=UnitType.ARMY,
            origin="MUN",
            order_type=OrderType.MOVE,
            target="BOH",
            is_explicit=True,
        ),
        "GER_A_SIL": Order(
            unit_id="GER_A_SIL",
            power="GERMANY",
            unit_type=UnitType.ARMY,
            origin="SIL",
            order_type=OrderType.SUPPORT,
            aux_unit_origin="MUN",
            target="BOH",
            is_explicit=True,
        ),
        "FRA_A_TYR": Order(
            unit_id="FRA_A_TYR",
            power="FRANCE",
            unit_type=UnitType.ARMY,
            origin="TYR",
            order_type=OrderType.MOVE,
            target="VEN",
            is_explicit=True,
        ),
        "FRA_A_PIE": Order(
            unit_id="FRA_A_PIE",
            power="FRANCE",
            unit_type=UnitType.ARMY,
            origin="PIE",
            order_type=OrderType.SUPPORT,
            aux_unit_origin="TYR",
            target="VEN",
            is_explicit=True,
        ),
    }

    snap1 = _state(units=units, orders=move_orders, ownership=ownership)
    res1 = adjudicate_turn(snap1.units, snap1.orders, snap1.ownership, "Spring", 1901, "Movement")
    assert res1.next_phase == "Retreats"

    # Retreats: Austria A BOH chooses DISBAND (could have retreated to GAL/VIE)
    retreat_orders = {
        "AUS_A_BOH": Order(
            unit_id="AUS_A_BOH",
            power="AUSTRIA",
            unit_type=UnitType.ARMY,
            origin="BOH",
            order_type=OrderType.DISBAND,
            is_explicit=True,
        ),
    }
    snap2 = _state(
        season="Spring",
        year=1901,
        phase="Retreats",
        units=res1.new_units,
        orders=retreat_orders,
        ownership=res1.new_ownership,
        retreats=res1.retreats,
    )
    res2 = adjudicate_turn(
        snap2.units,
        snap2.orders,
        snap2.ownership,
        "Spring",
        1901,
        "Retreats",
        retreats=snap2.retreats,
    )
    current = _state(
        season="Fall",
        year=1901,
        phase="Movement",
        units=res2.new_units,
        ownership=res2.new_ownership,
    )

    ledger = compute_campaign_stats([snap1, snap2], current)
    assert ledger.turns_resolved == 2
    assert ledger.powers["ENGLAND"].convoys_executed == 1
    assert ledger.powers["ENGLAND"].foreign_convoys == 1
    assert ledger.powers["FRANCE"].foreign_convoys == 1
    assert ledger.powers["GERMANY"].enemies_dislodged == 1
    assert ledger.powers["FRANCE"].enemies_dislodged == 1
    # Italy VEN had all neighbors occupied/blocked -> destroyed immediately in Movement (0 disbanded)
    assert ledger.powers["ITALY"].units_destroyed == 1
    assert ledger.powers["ITALY"].units_disbanded == 0
    # Austria BOH dislodged and disbanded in Retreats (counted under units_destroyed, not units_disbanded)
    assert ledger.powers["AUSTRIA"].units_destroyed == 1
    assert ledger.powers["AUSTRIA"].units_disbanded == 0


def test_winter_adjustments_builds_disbands_and_waives():
    units = [
        Unit(id="FRA_A_BUR", power="FRANCE", unit_type=UnitType.ARMY, province="BUR"),
        Unit(id="ITA_A_TYR", power="ITALY", unit_type=UnitType.ARMY, province="TYR"),
        Unit(id="ENG_F_EDI", power="ENGLAND", unit_type=UnitType.FLEET, province="EDI"),
        Unit(id="ENG_F_LVP", power="ENGLAND", unit_type=UnitType.FLEET, province="LVP"),
    ]
    ownership = {
        "PAR": "FRANCE",
        "BRE": "FRANCE",
        "MAR": "FRANCE",
        "NAP": "ITALY",
        "ROM": "ITALY",
        "LON": "ENGLAND",
    }
    orders = {
        "BUILD_FRANCE_PAR": Order(
            unit_id="BUILD_FRANCE_PAR",
            power="FRANCE",
            unit_type=UnitType.ARMY,
            origin="PAR",
            order_type=OrderType.BUILD,
            is_explicit=True,
        ),
        "BUILD_FRANCE_BRE": Order(
            unit_id="BUILD_FRANCE_BRE",
            power="FRANCE",
            unit_type=UnitType.FLEET,
            origin="BRE",
            order_type=OrderType.WAIVE,
            is_explicit=True,
        ),
        "BUILD_ITALY_NAP": Order(
            unit_id="BUILD_ITALY_NAP",
            power="ITALY",
            unit_type=UnitType.FLEET,
            origin="NAP",
            order_type=OrderType.BUILD,
            is_explicit=True,
        ),
        "ENG_F_LVP": Order(
            unit_id="ENG_F_LVP",
            power="ENGLAND",
            unit_type=UnitType.FLEET,
            origin="LVP",
            order_type=OrderType.DISBAND,
            is_explicit=True,
        ),
    }

    snap = _state(
        season="Winter",
        year=1901,
        phase="Adjustments",
        units=units,
        orders=orders,
        ownership=ownership,
    )
    res = adjudicate_turn(snap.units, snap.orders, snap.ownership, "Winter", 1901, "Adjustments")
    current = _state(
        season="Spring",
        year=1902,
        phase="Movement",
        units=res.new_units,
        ownership=res.new_ownership,
    )

    ledger = compute_campaign_stats([snap], current)
    fra = ledger.powers["FRANCE"]
    assert fra.units_built == 1
    assert fra.armies_built == 1
    assert fra.fleets_built == 0
    assert fra.builds_waived == 1

    ita = ledger.powers["ITALY"]
    assert ita.units_built == 1
    assert ita.fleets_built == 1
    assert ita.armies_built == 0

    eng = ledger.powers["ENGLAND"]
    assert eng.units_disbanded == 1


def test_sc_timeline_captures_losses_elimination_surrender_and_awards():
    # Fall 1901 Movement: France takes BEL (from Germany) and TUN (neutral).
    units = [
        Unit(id="FRA_A_PIC", power="FRANCE", unit_type=UnitType.ARMY, province="PIC"),
        Unit(id="FRA_F_ION", power="FRANCE", unit_type=UnitType.FLEET, province="ION"),
        Unit(id="ENG_F_NTH", power="ENGLAND", unit_type=UnitType.FLEET, province="NTH"),
    ]
    ownership = {
        "PAR": "FRANCE",
        "BEL": "GERMANY",
        "LON": "ENGLAND",
    }
    orders = {
        "FRA_A_PIC": Order(
            unit_id="FRA_A_PIC",
            power="FRANCE",
            unit_type=UnitType.ARMY,
            origin="PIC",
            order_type=OrderType.MOVE,
            target="BEL",
            is_explicit=True,
        ),
        "ENG_F_NTH": Order(
            unit_id="ENG_F_NTH",
            power="ENGLAND",
            unit_type=UnitType.FLEET,
            origin="NTH",
            order_type=OrderType.SUPPORT,
            aux_unit_origin="PIC",
            target="BEL",
            is_explicit=True,
        ),
        "FRA_F_ION": Order(
            unit_id="FRA_F_ION",
            power="FRANCE",
            unit_type=UnitType.FLEET,
            origin="ION",
            order_type=OrderType.MOVE,
            target="TUN",
            is_explicit=True,
        ),
    }
    snap = _state(
        season="Fall", year=1901, phase="Movement", units=units, orders=orders, ownership=ownership
    )
    res = adjudicate_turn(snap.units, snap.orders, snap.ownership, "Fall", 1901, "Movement")
    current = _state(
        season="Winter",
        year=1901,
        phase="Adjustments",
        units=res.new_units,
        ownership=res.new_ownership,
        surrendered_powers=["ITALY"],
    )

    ledger = compute_campaign_stats([snap], current)
    fra = ledger.powers["FRANCE"]
    assert fra.current_scs == 3
    assert fra.peak_scs == 3
    assert fra.scs_captured == 2

    ger = ledger.powers["GERMANY"]
    assert ger.current_scs == 0
    assert ger.peak_scs == 1
    assert ger.scs_lost == 1
    assert ger.is_eliminated is True

    ita = ledger.powers["ITALY"]
    assert ita.is_surrendered is True

    assert len(ledger.sc_timeline) == 2
    assert ledger.sc_timeline[0].counts["FRANCE"] == 1
    assert ledger.sc_timeline[1].counts["FRANCE"] == 3

    award_ids = {a.id for a in ledger.awards}
    assert "kingmaker" in award_ids
    kingmaker = next(a for a in ledger.awards if a.id == "kingmaker")
    assert kingmaker.power == "ENGLAND"
    assert kingmaker.count == 1


def test_support_with_no_destination_is_not_counted_as_a_support():
    """A support draft with no target holds at adjudication, so it gave no support (#771)."""
    units = [
        Unit(id="FRA_A_PAR", power="FRANCE", unit_type=UnitType.ARMY, province="PAR"),
        Unit(id="GER_A_BUR", power="GERMANY", unit_type=UnitType.ARMY, province="BUR"),
    ]
    ownership = {"PAR": "FRANCE", "MUN": "GERMANY"}
    orders = {
        "GER_A_BUR": Order(
            unit_id="GER_A_BUR",
            power="GERMANY",
            unit_type=UnitType.ARMY,
            origin="BUR",
            order_type=OrderType.SUPPORT,
            aux_unit_origin="PAR",
            is_explicit=True,
        ),
    }
    snap = _state(units=units, orders=orders, ownership=ownership)
    res = adjudicate_turn(snap.units, snap.orders, snap.ownership, "Spring", 1901, "Movement")
    current = _state(season="Fall", units=res.new_units, ownership=res.new_ownership)

    ledger = compute_campaign_stats([snap], current)
    assert ledger.powers["GERMANY"].foreign_supports_given == 0
    assert ledger.powers["FRANCE"].foreign_supports_received == 0
    assert ledger.support_matrix["GERMANY"]["FRANCE"] == 0


def test_secrecy_invariant_ignores_live_unresolved_orders():
    units = [
        Unit(id="FRA_A_PAR", power="FRANCE", unit_type=UnitType.ARMY, province="PAR"),
        Unit(id="GER_A_MUN", power="GERMANY", unit_type=UnitType.ARMY, province="MUN"),
    ]
    ownership = {"PAR": "FRANCE", "MUN": "GERMANY"}
    secret_live_orders = {
        "FRA_A_PAR": Order(
            unit_id="FRA_A_PAR",
            power="FRANCE",
            unit_type=UnitType.ARMY,
            origin="PAR",
            order_type=OrderType.MOVE,
            target="BUR",
            is_explicit=True,
        ),
        "GER_A_MUN": Order(
            unit_id="GER_A_MUN",
            power="GERMANY",
            unit_type=UnitType.ARMY,
            origin="MUN",
            order_type=OrderType.SUPPORT,
            aux_unit_origin="PAR",
            target="BUR",
            is_explicit=True,
        ),
    }
    current = _state(units=units, orders=secret_live_orders, ownership=ownership)

    ledger = compute_campaign_stats([], current)
    assert ledger.turns_resolved == 0
    assert ledger.powers["FRANCE"].moves_succeeded == 0
    assert ledger.powers["FRANCE"].moves_bounced == 0
    assert ledger.powers["GERMANY"].foreign_supports_given == 0
    assert ledger.support_matrix["GERMANY"]["FRANCE"] == 0
    assert ledger.attack_matrix["FRANCE"]["GERMANY"] == 0


def test_press_messages_award_counts_all_types_only_after_game_over():
    from domain.press import PressMessage

    messages = [
        PressMessage(
            id="p1",
            seq=1,
            sender="FRANCE",
            anonymous=False,
            recipients=[],
            body="Public",
            sent_at="2026-11-15T00:00:00+00:00",
            season="Spring",
            year=1901,
            phase="Movement",
        ),
        PressMessage(
            id="p2",
            seq=2,
            sender="GERMANY",
            anonymous=False,
            recipients=["FRANCE"],
            body="Private",
            sent_at="2026-11-15T00:01:00+00:00",
            season="Spring",
            year=1901,
            phase="Movement",
        ),
        PressMessage(
            id="p3",
            seq=3,
            sender="GERMANY",
            anonymous=True,
            recipients=[],
            body="Anon public",
            sent_at="2026-11-15T00:02:00+00:00",
            season="Spring",
            year=1901,
            phase="Movement",
        ),
        PressMessage(
            id="p4",
            seq=4,
            sender="GERMANY",
            anonymous=True,
            recipients=["ENGLAND"],
            body="Anon private",
            sent_at="2026-11-15T00:03:00+00:00",
            season="Spring",
            year=1901,
            phase="Movement",
        ),
    ]

    # Mid-game (winner is None): press counts stay 0 and award is omitted.
    midgame = compute_campaign_stats([], _state(), press_messages=messages)
    assert midgame.powers["FRANCE"].press_messages_sent == 0
    assert midgame.powers["GERMANY"].press_messages_sent == 0
    assert all(a.id != "silver_tongue" for a in midgame.awards)

    # Game over (winner is set): public + private + anonymous messages are all counted.
    finished_state = _state().model_copy(update={"winner": "FRANCE"})
    finished = compute_campaign_stats([], finished_state, press_messages=messages)
    assert finished.powers["FRANCE"].press_messages_sent == 1
    assert finished.powers["GERMANY"].press_messages_sent == 3
    award = next((a for a in finished.awards if a.id == "silver_tongue"), None)
    assert award is not None
    assert award.power == "GERMANY"
    assert award.count == 3
    assert award.value == "3 messages"


def test_dislodged_unit_awaiting_retreat_is_not_eliminated():
    from engine.game_record import _outcome

    current = _state(
        season="Fall",
        year=1905,
        phase="Retreats",
        units=[
            Unit(
                id="AUS_A_BOH",
                power="AUSTRIA",
                unit_type=UnitType.ARMY,
                province="BOH",
                is_dislodged=True,
            ),
        ],
        retreats={"AUS_A_BOH": ["GAL"]},
        ownership={},
        draw_powers=["AUSTRIA", "FRANCE"],
    )

    ledger = compute_campaign_stats([], current)
    aus = ledger.powers["AUSTRIA"]
    assert aus.current_scs == 0
    assert aus.is_eliminated is False
    assert _outcome(aus, current.winner) == "survived"

    # With no units and 0 SCs, the power is eliminated.
    assert ledger.powers["ITALY"].is_eliminated is True
    assert _outcome(ledger.powers["ITALY"], current.winner) == "eliminated"


def test_press_messages_award_counts_on_draw():
    from domain.press import PressMessage

    messages = [
        PressMessage(
            id="p1",
            seq=1,
            sender="FRANCE",
            anonymous=False,
            recipients=[],
            body="Draw proposal",
            sent_at="2026-11-15T00:00:00+00:00",
            season="Spring",
            year=1905,
            phase="Movement",
        ),
        PressMessage(
            id="p2",
            seq=2,
            sender="GERMANY",
            anonymous=False,
            recipients=["FRANCE"],
            body="Agreed",
            sent_at="2026-11-15T00:01:00+00:00",
            season="Spring",
            year=1905,
            phase="Movement",
        ),
        PressMessage(
            id="p3",
            seq=3,
            sender="GERMANY",
            anonymous=True,
            recipients=[],
            body="Cheers",
            sent_at="2026-11-15T00:02:00+00:00",
            season="Spring",
            year=1905,
            phase="Movement",
        ),
    ]

    drawn = compute_campaign_stats(
        [], _state(draw_powers=["FRANCE", "GERMANY"]), press_messages=messages
    )
    assert drawn.powers["FRANCE"].press_messages_sent == 1
    assert drawn.powers["GERMANY"].press_messages_sent == 2
    award = next((a for a in drawn.awards if a.id == "silver_tongue"), None)
    assert award is not None
    assert award.power == "GERMANY"
    assert award.count == 2
    assert award.value == "2 messages"
