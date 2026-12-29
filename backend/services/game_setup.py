"""A new match from what the host picked on the new game page (issue #292).

Creating a match is two steps, each the one place an option hooks in:

- `check_new_game` refuses a request that does not fit its map, with the 4xx a host would see.
- `new_game_state` builds the starting board and records the rules on it.

The host picks no country here: they claim a seat in the waiting room like everyone else (or
sign up to a random draw's pool, which is drawn at Start, `services/waiting_room.py`). A client
may still name `creator_power` to seat the host at once, outside a draw.

An option that changes the starting board (countries left out, a Setup turn) adds its work to
`new_game_state`; one that only limits what players may do later (press rules) needs nothing here
beyond being recorded, and is enforced where that action is taken.
"""

from domain.game_rules import StartUnlock
from domain.game_state import DAY_MINUTES, ClockMode, GameState, TimerSettings
from domain.requests import CreateGameRequest
from engine.order_utils import refresh_diagnostics_and_simulation
from engine.setup_turn import can_choose_starting_forces, setup_turn_of
from engine.topology.board import BoardTopology
from engine.topology.registry import get_topology
from fastapi import HTTPException
from scenarios.presets import build_scenario
from security.map_access import require_public_map
from storage import map_store
from storage.map_store import InvalidMapAssetError, MapNotFoundError


def topology_for_new_game(map_id: str) -> BoardTopology:
    """The map a new match is played on: 404 when missing or unpublished draft, 400 when broken."""
    require_public_map(map_store.get_map_store(), map_id)
    try:
        return get_topology(map_id)
    except MapNotFoundError as ex:
        raise HTTPException(status_code=404, detail=str(ex)) from ex
    except InvalidMapAssetError as ex:
        raise HTTPException(status_code=400, detail=str(ex)) from ex


def check_new_game(req: CreateGameRequest, topo: BoardTopology) -> None:
    """Refuse a request whose choices the map cannot hold.

    The host needs no country: without `creator_power` they start with no seat and claim one in
    the waiting room. In a game whose countries are drawn (`GameRules.assignment`) a named country
    is ignored, since only the draw gives countries out, and Start waits for a full pool
    (`start_unlock` is set to `full`).
    """
    if req.rules.draws_countries():
        req.creator_power = None
        req.rules.start_unlock = StartUnlock.FULL
    if req.creator_power is not None and req.creator_power not in topo.power_set:
        raise HTTPException(
            status_code=422,
            detail=f"Power '{req.creator_power}' is not playable on map '{topo.map_id}'.",
        )
    if req.is_private and not (req.passcode or "").strip():
        raise HTTPException(status_code=422, detail="A private game needs a passcode.")
    _check_inactive_powers(req, topo)
    _check_clock(req.clock)
    _check_end_year(req, topo)
    if req.rules.chooses_starting_forces() and not can_choose_starting_forces(topo):
        raise HTTPException(
            status_code=422,
            detail=f"Map '{topo.map_id}' cannot let players pick their starting forces: some of "
            "its starting units stand outside their home centers.",
        )


# The lengths the new game page offers (#436). The host may set others later, from Turn and Clock
# Settings, but a new game starts from these.
LIVE_VOTE_CHOICES = range(10, 61, 5)
LIVE_FIXED_CHOICES = range(5, 31, 5)
LONG_DAY_CHOICES = range(1, 8)


def _check_clock(clock: TimerSettings) -> None:
    if clock.mode == ClockMode.LIVE:
        if len(clock.vote_minutes) != 3 or any(
            m not in LIVE_VOTE_CHOICES for m in clock.vote_minutes
        ):
            raise HTTPException(
                status_code=422,
                detail="A live game offers three vote lengths from 10 to 60 minutes, in steps of 5.",
            )
        if any(
            m not in LIVE_FIXED_CHOICES for m in (clock.retreat_minutes, clock.adjustment_minutes)
        ):
            raise HTTPException(
                status_code=422,
                detail="A live game's Retreats and Builds run 5 to 30 minutes, in steps of 5.",
            )
    elif clock.mode == ClockMode.LONG:
        lengths = (clock.movement_minutes, clock.retreat_minutes, clock.adjustment_minutes)
        if any(m % DAY_MINUTES or m // DAY_MINUTES not in LONG_DAY_CHOICES for m in lengths):
            raise HTTPException(
                status_code=422,
                detail="A long game's Orders, Retreats and Builds each run 1 to 7 days.",
            )


# The last end year a host may pick, in years after the map's first. Mirrored by the client's
# `gameOptions/options/endYear.tsx`.
MAX_END_YEAR_SPAN = 30


def _check_end_year(req: CreateGameRequest, topo: BoardTopology) -> None:
    """An end year must be one the game reaches, and not so far off that it means nothing."""
    first, last = topo.start_year, topo.start_year + MAX_END_YEAR_SPAN
    if req.rules.end_year is not None and not first <= req.rules.end_year <= last:
        raise HTTPException(
            status_code=422,
            detail=f"The end year must be from {first} to {last} on map '{topo.map_id}'.",
        )


def _check_inactive_powers(req: CreateGameRequest, topo: BoardTopology) -> None:
    """Countries left out must be on the map, once each, not the host's (if named), and leave two."""
    inactive = req.rules.inactive_powers
    if unknown := [p for p in inactive if p not in topo.power_set]:
        raise HTTPException(
            status_code=422,
            detail=f"{', '.join(unknown)} cannot sit out: not a country on map '{topo.map_id}'.",
        )
    if len(set(inactive)) != len(inactive):
        raise HTTPException(status_code=422, detail="A country is left out more than once.")
    if req.creator_power is not None and req.creator_power in inactive:
        raise HTTPException(
            status_code=422, detail=f"{req.creator_power} is your country, so it must play."
        )
    if len(req.rules.powers_in_play(topo.powers)) < 2:
        raise HTTPException(status_code=422, detail="At least two countries must play.")


def new_game_state(req: CreateGameRequest, game_id: str, topo: BoardTopology) -> GameState:
    """The starting board of a new match, with the host's rules recorded on it."""
    state = build_scenario("standard_1901", req.creator_power, game_id, map_id=topo.map_id)
    state.rules = req.rules.model_copy(deep=True)
    state.timer_settings = req.clock.model_copy(deep=True)
    prepare_starting_board(state)
    return state


def prepare_starting_board(state: GameState) -> None:
    """Apply the rules that change a match's starting board to a board built from its map's start:
    countries left out, then a Setup turn. Called on a new match and whenever a match's board is
    rebuilt from that start, since the rules outlive the board."""
    leave_out_inactive_powers(state)
    if state.rules.chooses_starting_forces():
        begin_with_setup(state)


def begin_with_setup(state: GameState) -> None:
    """Empty the board and move it to the Setup turn (#293), where each country owes a build per
    home center it owns. The centers stay owned, so a country left out still has none."""
    topo = get_topology(state.map_id)
    state.season, state.year, state.phase = setup_turn_of(topo)
    state.units = []
    state.orders = {}
    state.builds = None
    state.retreats = None
    state.turn_history = [f"Game initialized — Setup before {topo.start_season} {topo.start_year}."]
    refresh_diagnostics_and_simulation(state)


def leave_out_inactive_powers(state: GameState) -> None:
    """Clear the board of the countries this match leaves out (`GameRules.inactive_powers`).

    Their units and orders go, and their centers become neutral, so they are eliminated from the
    first turn and anyone may take their centers. Called on a new match and whenever a match's
    board is rebuilt from a scenario, since the rules outlive the board.
    """
    left_out = set(state.rules.inactive_powers)
    if not left_out:
        return
    state.units = [u for u in state.units if u.power not in left_out]
    kept = {u.id for u in state.units}
    state.orders = {uid: o for uid, o in state.orders.items() if uid in kept}
    state.ownership = {prov: p for prov, p in state.ownership.items() if p not in left_out}
    if state.active_power in left_out:
        state.active_power = next(p for p in get_topology(state.map_id).powers if p not in left_out)
