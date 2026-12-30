"""What a phase's resolution reads back from the engine, and the results it adds to."""

from dataclasses import dataclass, field

from domain.board import Unit
from domain.orders import Order, OrderResolution
from engine.godip.protocol import PhaseOutcome, UnitOutcome
from engine.topology.board import BoardTopology


@dataclass
class ResolutionContext:
    units: list[Unit]
    orders: dict[str, Order]
    outcome: PhaseOutcome
    topology: BoardTopology
    resolutions: dict[str, OrderResolution] = field(default_factory=dict)
    summary: list[str] = field(default_factory=list)
    new_units: list[Unit] = field(default_factory=list)

    def outcome_of(self, u: Unit) -> UnitOutcome:
        return self.outcome.units[u.id]

    def province_name(self, code: str | None) -> str:
        if not code:
            return ""
        return self.topology.province_name(code)
