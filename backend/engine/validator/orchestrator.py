"""validate_orders: run every check for the current phase, in a fixed order."""

from typing import Any

from domain.board import PowerId, Unit
from domain.issues import ValidationIssue
from domain.orders import Order
from engine.setup_turn import is_setup_turn
from engine.topology.board import BoardTopology
from engine.validator.adjustments import validate_adjustments
from engine.validator.diagnostics import check_friendly_bounces
from engine.validator.issues import IssueCollector
from engine.validator.legality import check_unit_orders
from engine.validator.retreats import validate_retreats


def validate_orders(
    units: list[Unit],
    orders: dict[str, Order],
    include_unassigned_warnings: bool = False,
    target_power: PowerId | None = None,
    phase: str = "Movement",
    builds: dict[str, Any] | None = None,
    retreats: dict[str, Any] | None = None,
    topology: BoardTopology | None = None,
    year: int | None = None,
) -> list[ValidationIssue]:
    """
    Perform comprehensive legality & tactical sanity checks on all current orders.
    Supports Movement, Retreats, and Winter Adjustments phases.
    """
    collector = IssueCollector(target_power, topology=topology)
    unit_by_prov: dict[str, Unit] = {u.province: u for u in units if not u.is_dislodged}

    if phase == "Retreats":
        validate_retreats(units, orders, retreats, include_unassigned_warnings, collector)
        return collector.issues

    if phase == "Adjustments":
        setup = year is not None and is_setup_turn("Winter", year, phase, collector.topology)
        validate_adjustments(
            units, orders, builds, include_unassigned_warnings, collector, setup=setup
        )
        return collector.issues

    check_unit_orders(units, orders, unit_by_prov, include_unassigned_warnings, collector)
    check_friendly_bounces(units, orders, unit_by_prov, collector)
    return collector.issues
