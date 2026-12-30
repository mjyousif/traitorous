"""The questions this app asks `godip-bridge`, and its answers as objects.

`godip-bridge/internal/turn` and `internal/board` are the other side of this file.
"""

import json
from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from typing import Any

from domain.board import PowerId, Unit, UnitType
from domain.map_pack import NodeLayer
from domain.orders import Order, OrderType
from engine.godip.process import BridgeProcess
from engine.topology.board import BoardTopology

_bridge = BridgeProcess()


@dataclass(frozen=True, slots=True)
class MapProblem:
    """One reason a map cannot be played."""

    code: str
    message: str
    province: str | None = None
    power: PowerId | None = None


def validate_map(nodes: NodeLayer) -> list[MapProblem]:
    """Every reason the rules engine finds against a map. Raises `GodipError` if it cannot play
    the map for a reason of its own."""
    answer = _bridge.ask("validate_map", f'"map":{nodes.model_dump_json(by_alias=True)}')
    return [MapProblem(**problem) for problem in answer["problems"]]


@dataclass(frozen=True, slots=True)
class UnitOutcome:
    """What became of one unit and of its order."""

    # False for an order the unit could not carry out on this board, whatever anyone else did.
    legal: bool = True
    # godip's name for why the order was illegal or failed, such as "ErrBounce".
    error: str | None = None
    # A support or convoy that came to nothing because of what other units did.
    void: bool = False
    dislodged: bool = False
    dislodged_by: str | None = None
    retreats: tuple[str, ...] = ()
    destroyed: bool = False
    province: str = ""
    coast: str | None = None


@dataclass(frozen=True, slots=True)
class PhaseOutcome:
    """The board after a phase."""

    units: dict[str, UnitOutcome]
    built: list[Unit]
    supply_centers: dict[str, PowerId]
    next_season: str
    next_year: int
    next_phase: str
    adjustments: dict[str, dict[str, Any]] = field(default_factory=dict)
    winner: PowerId | None = None


def _unit(unit: Unit) -> dict[str, Any]:
    return {
        "id": unit.id,
        "power": unit.power,
        "type": UnitType(unit.unit_type).value,
        "province": unit.province,
        "coast": unit.coast,
        "dislodged": unit.is_dislodged,
    }


def _order(order: Order) -> dict[str, Any]:
    coast = order.target_coast
    if order.order_type == OrderType.BUILD:
        coast = order.origin_coast or coast
    return {
        "unitId": order.unit_id,
        "power": order.power,
        "type": order.order_type.value,
        "unitType": UnitType(order.unit_type).value,
        "origin": order.origin,
        "of": order.aux_unit_origin,
        "target": order.target,
        "coast": coast,
        "viaConvoy": order.via_convoy,
    }


def _body(topology: BoardTopology, **members: Any) -> str:
    fields = json.dumps(members, separators=(",", ":"))
    return f'"map":{topology.nodes_json},{fields[1:-1]}'


def adjudicate(
    topology: BoardTopology,
    units: Iterable[Unit],
    orders: Iterable[Order],
    supply_centers: Mapping[str, PowerId],
    season: str,
    year: int,
    phase: str,
    retreats: Mapping[str, list[str]] | None = None,
) -> PhaseOutcome:
    """Play one phase. `retreats` lists where each dislodged unit may go, by unit ID."""
    answer = _bridge.ask(
        "adjudicate",
        _body(
            topology,
            victoryCenters=topology.victory_centers,
            phase={"season": season, "year": year, "type": phase},
            units=[_unit(u) for u in units],
            orders=[_order(o) for o in orders],
            supplyCenters=dict(supply_centers),
            retreats=retreats or {},
        ),
    )
    return PhaseOutcome(
        units={u["unitId"]: _outcome(u) for u in answer["units"] or []},
        built=[
            Unit(
                id="",
                power=u["power"],
                unit_type=u["type"],
                province=u["province"],
                coast=u.get("coast"),
            )
            for u in answer.get("built", [])
        ],
        supply_centers=answer["supplyCenters"],
        next_season=answer["next"]["season"],
        next_year=answer["next"]["year"],
        next_phase=answer["next"]["type"],
        adjustments=answer.get("adjustments", {}),
        winner=answer.get("winner"),
    )


def _outcome(answer: dict[str, Any]) -> UnitOutcome:
    return UnitOutcome(
        legal=answer["legal"],
        error=answer.get("error"),
        void=answer.get("void", False),
        dislodged=answer.get("dislodged", False),
        dislodged_by=answer.get("dislodgedBy"),
        retreats=tuple(answer.get("retreats", ())),
        destroyed=answer.get("destroyed", False),
        province=answer["province"],
        coast=answer.get("coast"),
    )


@dataclass(frozen=True, slots=True)
class PhaseOptions:
    """What a board allows before anyone gives an order."""

    # What each power may build (above zero) or must disband, and its empty home centers.
    adjustments: dict[str, dict[str, Any]]
    # The empty neighbors each dislodged unit could go to, by unit ID.
    retreats: dict[str, list[str]]


def phase_options(
    topology: BoardTopology, units: Iterable[Unit], supply_centers: Mapping[str, PowerId]
) -> PhaseOptions:
    """What a winter or retreat phase on this board would have to settle."""
    answer = _bridge.ask(
        "phase_options",
        _body(topology, units=[_unit(u) for u in units], supplyCenters=dict(supply_centers)),
    )
    return PhaseOptions(adjustments=answer["adjustments"], retreats=answer["retreats"])
