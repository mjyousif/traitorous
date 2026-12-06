"""Collect validation issues, numbered in the order they are found."""

from domain.board import PowerId
from domain.issues import IssueCode, IssueSeverity, ValidationIssue
from engine.topology.board import BoardTopology
from engine.topology.registry import get_topology


def province_name(code: str | None, topology: BoardTopology | None = None) -> str:
    if not code:
        return "Unknown"
    provinces = (topology or get_topology()).provinces
    return provinces[code].name if code in provinces else code


class IssueCollector:
    """Numbers each issue as it is found and keeps only the requested power's.

    Ids run `issue_<n>_<code>` across every check, so the checks must run in a fixed order.
    """

    def __init__(
        self,
        target_power: PowerId | None = None,
        topology: BoardTopology | None = None,
    ):
        self.target_power = target_power
        self.topology = topology or get_topology()
        self.issues: list[ValidationIssue] = []
        self._counter = 0

    def province_name(self, code: str | None) -> str:
        return province_name(code, topology=self.topology)

    def power_name(self, power: PowerId) -> str:
        return self.topology.power_name(power)

    def add(
        self,
        severity: IssueSeverity,
        code: IssueCode,
        title: str,
        message: str,
        unit_ids: list[str],
        provinces: list[str],
        power: PowerId,
    ) -> None:
        if self.target_power and power != self.target_power:
            return
        self._counter += 1
        self.issues.append(
            ValidationIssue(
                id=f"issue_{self._counter}_{code.value}",
                severity=severity,
                code=code,
                title=title,
                message=message,
                unit_ids=unit_ids,
                provinces=provinces,
                power=power,
            )
        )
