from datetime import datetime, timezone

from domain.board import PowerId, Unit, UnitType
from domain.game_state import GameParticipant, GameState, MultiplayerGameSummary
from domain.ids import DEFAULT_GAME_ID, DEFAULT_MAP_ID
from domain.orders import Order, OrderType
from engine.order_utils import (
    create_default_orders,
    refresh_diagnostics_and_simulation,
)
from engine.topology.registry import get_topology
from scenarios.dev_campaigns import (
    build_all_pieces_units,
    build_one_turn_from_win_history,
    build_one_turn_from_win_scenario,
    seed_dev_games,
)

SCENARIO_IDS = {
    "standard_1901",
    "tactical_blunders_demo",
    "spring_retreats_demo",
    "winter_adjustments_demo",
    "one_turn_from_win",
}
FIRST_YEAR = 1901
PHASES_BY_SEASON = {
    "Spring": {"Movement", "Retreats"},
    "Fall": {"Movement", "Retreats"},
    "Winter": {"Adjustments"},
}


def build_initial_game_state(
    map_id: str = DEFAULT_MAP_ID,
    active_power: PowerId | None = None,
    game_id: str = DEFAULT_GAME_ID,
    *,
    scenario_id: str | None = None,
) -> GameState:
    """Construct a fresh Turn-1 GameState directly from a Map Pack's BoardTopology."""
    topo = get_topology(map_id)
    units = topo.initial_units()
    ownership = topo.initial_ownership()
    orders = create_default_orders(units)
    resolved_power = active_power if active_power in topo.power_set else topo.powers[0]
    resolved_scenario = scenario_id or (
        "standard_1901" if map_id == DEFAULT_MAP_ID else f"{map_id}_start"
    )
    game = GameState(
        game_id=game_id,
        season=topo.start_season,
        year=topo.start_year,
        phase="Movement",
        map_id=map_id,
        scenario_id=resolved_scenario,
        active_power=resolved_power,
        units=units,
        orders=orders,
        ownership=ownership,
        finalized_powers=[],
        issues=[],
        preview=None,
        turn_history=[
            f"Game initialized — {topo.start_season} {topo.start_year} Diplomatic & Movement Phase."
        ],
    )
    refresh_diagnostics_and_simulation(game)
    return game


def build_scenario(
    scenario_id: str,
    active_power: PowerId | None = None,
    game_id: str = DEFAULT_GAME_ID,
    map_id: str = DEFAULT_MAP_ID,
) -> GameState:
    if (
        map_id != DEFAULT_MAP_ID
        or scenario_id == "standard_1901"
        or scenario_id not in SCENARIO_IDS
    ):
        return build_initial_game_state(
            map_id=map_id,
            active_power=active_power,
            game_id=game_id,
            scenario_id=scenario_id if map_id == DEFAULT_MAP_ID else None,
        )

    topo = get_topology(DEFAULT_MAP_ID)
    units = topo.initial_units()
    ownership = topo.initial_ownership()
    orders = create_default_orders(units)

    season = "Spring"
    year = 1901
    phase = "Movement"
    turn_hist = ["Game initialized — Spring 1901 Diplomatic & Movement Phase."]
    retreats_data = None
    builds_data = None
    default_power: PowerId = "FRANCE"

    if scenario_id == "tactical_blunders_demo":
        orders["FRA_A_PAR"] = Order(
            unit_id="FRA_A_PAR",
            power="FRANCE",
            unit_type=UnitType.ARMY,
            origin="PAR",
            order_type=OrderType.MOVE,
            target="BUR",
            is_explicit=True,
        )
        orders["FRA_A_MAR"] = Order(
            unit_id="FRA_A_MAR",
            power="FRANCE",
            unit_type=UnitType.ARMY,
            origin="MAR",
            order_type=OrderType.MOVE,
            target="BUR",
            is_explicit=True,
        )
        orders["FRA_F_BRE"] = Order(
            unit_id="FRA_F_BRE",
            power="FRANCE",
            unit_type=UnitType.FLEET,
            origin="BRE",
            order_type=OrderType.MOVE,
            target="MAO",
            is_explicit=True,
        )
        orders["ENG_F_LON"] = Order(
            unit_id="ENG_F_LON",
            power="ENGLAND",
            unit_type=UnitType.FLEET,
            origin="LON",
            order_type=OrderType.MOVE,
            target="NTH",
            is_explicit=True,
        )
        orders["ENG_F_EDI"] = Order(
            unit_id="ENG_F_EDI",
            power="ENGLAND",
            unit_type=UnitType.FLEET,
            origin="EDI",
            order_type=OrderType.SUPPORT,
            aux_unit_origin="LON",
            target="NTH",
            is_explicit=True,
        )
        orders["ENG_A_LVP"] = Order(
            unit_id="ENG_A_LVP",
            power="ENGLAND",
            unit_type=UnitType.ARMY,
            origin="LVP",
            order_type=OrderType.MOVE,
            target="YOR",
            is_explicit=True,
        )

    elif scenario_id == "spring_retreats_demo":
        season = "Spring"
        year = 1901
        phase = "Retreats"
        turn_hist = [
            "Game initialized with Spring 1901 Retreats demo.",
            "Spring 1901: German Army in Burgundy was dislodged by French advance from Marseilles.",
        ]
        units = [u for u in units if u.id != "GER_A_MUN"]
        dislodged_ger = Unit(
            id="GER_A_MUN",
            power="GERMANY",
            unit_type=UnitType.ARMY,
            province="BUR",
            is_dislodged=True,
        )
        units.append(dislodged_ger)
        for u in units:
            if u.id == "FRA_A_MAR":
                u.province = "BUR"
        orders = create_default_orders(units, phase)
        retreats_data = {"GERMANY": {"A BUR": ["RUH", "BEL", "MUN", "PIC", "GAS"]}}
        default_power = "GERMANY"

    elif scenario_id == "winter_adjustments_demo":
        season = "Winter"
        year = 1901
        phase = "Adjustments"
        turn_hist = [
            "Game initialized with Winter 1901 Adjustments demo.",
            "Winter 1901: France holds 5 Supply Centers with 3 units (+2 builds pending).",
        ]
        ownership = topo.initial_ownership()
        ownership["SPA"] = "FRANCE"
        ownership["POR"] = "FRANCE"
        ownership["RUM"] = "RUSSIA"
        ownership["TRI"] = "ITALY"
        for u in units:
            if u.id == "FRA_A_PAR":
                u.province = "BUR"
            elif u.id == "FRA_A_MAR":
                u.province = "SPA"
            elif u.id == "FRA_F_BRE":
                u.province = "MAO"
            elif u.id == "RUS_F_STP":
                u.province = "BOT"
                u.coast = None
            elif u.id == "AUS_F_TRI":
                u.province = "ALB"
        orders = create_default_orders(units, phase)
        default_power = "FRANCE"

    elif scenario_id == "one_turn_from_win":
        return build_one_turn_from_win_scenario(active_power, game_id)

    resolved_power = active_power if active_power is not None else default_power

    game = GameState(
        game_id=game_id,
        season=season,
        year=year,
        phase=phase,
        map_id=DEFAULT_MAP_ID,
        scenario_id=scenario_id,
        active_power=resolved_power,
        units=units,
        orders=orders,
        ownership=ownership,
        finalized_powers=[],
        issues=[],
        preview=None,
        turn_history=turn_hist,
        retreats=retreats_data,
        builds=builds_data,
    )
    refresh_diagnostics_and_simulation(game)
    return game


def build_scenario_history(scenario_id: str, game_id: str = DEFAULT_GAME_ID) -> list[GameState]:
    """Return pre-resolved history snapshots for scenarios that simulate mid/late campaigns."""
    if scenario_id != "one_turn_from_win":
        return []
    return build_one_turn_from_win_history(game_id)


__all__ = [
    "FIRST_YEAR",
    "PHASES_BY_SEASON",
    "SCENARIO_IDS",
    "build_all_pieces_units",
    "build_initial_game_state",
    "build_scenario",
    "build_scenario_history",
    "seed_dev_games",
    "seed_initial_multiplayer_lobbies",
]


def seed_initial_multiplayer_lobbies() -> None:
    from storage.phases import set_loaded_phase_state
    from storage.store import (
        GAME_SUMMARIES,
        GAMES,
        SANDBOX_CHECKPOINTS,
    )

    now_iso = datetime.now(timezone.utc).isoformat()

    g1_id = "mp_concert_104"
    g1_state = build_scenario("standard_1901", "FRANCE", g1_id)
    g1_state.orders["GER_A_BER"] = Order(
        unit_id="GER_A_BER",
        power="GERMANY",
        unit_type=UnitType.ARMY,
        origin="BER",
        order_type=OrderType.MOVE,
        target="KIE",
        is_explicit=True,
    )
    g1_state.orders["GER_F_KIE"] = Order(
        unit_id="GER_F_KIE",
        power="GERMANY",
        unit_type=UnitType.FLEET,
        origin="KIE",
        order_type=OrderType.MOVE,
        target="DEN",
        is_explicit=True,
    )
    g1_state.orders["GER_A_MUN"] = Order(
        unit_id="GER_A_MUN",
        power="GERMANY",
        unit_type=UnitType.ARMY,
        origin="MUN",
        order_type=OrderType.MOVE,
        target="RUH",
        is_explicit=True,
    )
    g1_state.finalized_powers = []
    refresh_diagnostics_and_simulation(g1_state)
    GAMES[g1_id] = g1_state
    SANDBOX_CHECKPOINTS[g1_id] = None
    set_loaded_phase_state(g1_id, phase_count=0, history=[])
    GAME_SUMMARIES[g1_id] = MultiplayerGameSummary(
        game_id=g1_id,
        name="Concert of Europe — Match #104",
        map_id=g1_state.map_id,
        status="active",
        season=g1_state.season,
        year=g1_state.year,
        phase=g1_state.phase,
        created_by="",
        creator_id="bot_bismarck",
        created_at=now_iso,
        participants={
            "GERMANY": GameParticipant(
                user_id="bot_bismarck",
                display_name="Otto von B.",
                power="GERMANY",
                joined_at=now_iso,
            ),
            "RUSSIA": GameParticipant(
                user_id="bot_romanov",
                display_name="Tsar Nicholas",
                power="RUSSIA",
                joined_at=now_iso,
            ),
        },
        finalized_powers=g1_state.finalized_powers,
        is_sandbox=False,
    )

    g2_id = "mp_med_crisis"
    g2_state = build_scenario("standard_1901", "ENGLAND", g2_id)
    GAMES[g2_id] = g2_state
    SANDBOX_CHECKPOINTS[g2_id] = None
    set_loaded_phase_state(g2_id, phase_count=0, history=[])
    GAME_SUMMARIES[g2_id] = MultiplayerGameSummary(
        game_id=g2_id,
        name="Mediterranean Crisis 1901",
        map_id=g2_state.map_id,
        status="waiting",
        season=g2_state.season,
        year=g2_state.year,
        phase=g2_state.phase,
        created_by="",
        creator_id="bot_cavour",
        created_at=now_iso,
        participants={
            "ITALY": GameParticipant(
                user_id="bot_cavour",
                display_name="Count Cavour",
                power="ITALY",
                joined_at=now_iso,
            ),
        },
        finalized_powers=[],
        is_sandbox=False,
    )
