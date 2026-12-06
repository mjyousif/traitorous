"""A new match from what the host picked on the new game page (issue #292).

Creating a match is two steps, each the one place an option hooks in:

- `check_new_game` refuses a request that does not fit its map, with the 4xx a host would see.
- `new_game_state` builds the starting board and records the rules on it.

An option that changes the starting board (countries left out, a Setup turn) adds its work to
`new_game_state`; one that only limits what players may do later (press rules) needs nothing here
beyond being recorded, and is enforced where that action is taken.
"""

from domain.game_state import GameState
from domain.requests import CreateGameRequest
from engine.topology.board import BoardTopology
from engine.topology.registry import get_topology
from fastapi import HTTPException
from scenarios.presets import build_scenario
from storage.map_store import InvalidMapAssetError, MapNotFoundError


def topology_for_new_game(map_id: str) -> BoardTopology:
    """The map a new match is played on: 404 when there is no such map, 400 when it is broken."""
    try:
        return get_topology(map_id)
    except MapNotFoundError as ex:
        raise HTTPException(status_code=404, detail=str(ex)) from ex
    except InvalidMapAssetError as ex:
        raise HTTPException(status_code=400, detail=str(ex)) from ex


def check_new_game(req: CreateGameRequest, topo: BoardTopology) -> None:
    """Refuse a request whose choices the map cannot hold."""
    if req.creator_power not in topo.power_set:
        raise HTTPException(
            status_code=422,
            detail=f"Power '{req.creator_power}' is not playable on map '{topo.map_id}'.",
        )
    if req.is_private and not (req.passcode or "").strip():
        raise HTTPException(status_code=422, detail="A private game needs a passcode.")


def new_game_state(req: CreateGameRequest, game_id: str, topo: BoardTopology) -> GameState:
    """The starting board of a new match, with the host's rules recorded on it."""
    state = build_scenario("standard_1901", req.creator_power, game_id, map_id=topo.map_id)
    state.rules = req.rules.model_copy(deep=True)
    return state
