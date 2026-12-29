"""Who holds the land that is not a supply center.

`GameState.ownership` maps supply centers to their owners, and also land provinces that are not
supply centers to the last power that stood in them, which only colours the map. A supply center
changes hands under the rulebook's Fall-only rule. Any other land province is claimed by a unit
that ends a movement or retreat phase in it, Spring or Fall, and keeps that owner after the unit
leaves until another power's unit ends a phase there (issue #258).
"""

from collections.abc import Iterable

from domain.board import PowerId, ProvinceType, Unit
from engine.topology.board import BoardTopology
from engine.topology.registry import get_topology


def is_claimable_territory(
    province: str,
    topology: BoardTopology | None = None,
) -> bool:
    """Land a unit claims by standing in it: neither sea, impassable, nor a supply center."""
    provinces = (topology or get_topology()).provinces
    info = provinces.get(province)
    return bool(
        info
        and not info.is_supply_center
        and info.type not in (ProvinceType.SEA, ProvinceType.IMPASSABLE)
    )


def supply_center_owners(
    ownership: dict[str, PowerId],
    topology: BoardTopology | None = None,
) -> dict[str, PowerId]:
    """Only the supply centers in `ownership`: what counts for builds, standings and victory."""
    provinces = (topology or get_topology()).provinces
    return {
        prov: pwr
        for prov, pwr in ownership.items()
        if prov in provinces and provinces[prov].is_supply_center
    }


def powers_in_game(
    units: Iterable[Unit],
    ownership: dict[str, PowerId],
    topology: BoardTopology | None = None,
) -> set[PowerId]:
    """Powers still alive on the board (holding at least one unit or supply center)."""
    return {u.power for u in units} | set(
        supply_center_owners(ownership, topology=topology).values()
    )


def claim_occupied_territory(
    ownership: dict[str, PowerId],
    units: list[Unit],
    topology: BoardTopology | None = None,
) -> None:
    """Give each non-supply-center land province to the power whose unit now stands in it."""
    topo = topology or get_topology()
    for unit in units:
        if not unit.is_dislodged and is_claimable_territory(unit.province, topology=topo):
            ownership[unit.province] = unit.power


def displayed_owners(
    ownership: dict[str, PowerId],
    topology: BoardTopology | None = None,
    inactive_powers: Iterable[PowerId] = (),
) -> dict[str, PowerId]:
    """Who each land province is drawn for on a map: `ownership`, plus home territory.

    A country the match leaves out (`GameRules.inactive_powers`) gets no home territory: its land
    draws neutral until a playing country claims it (issue #750).
    """
    provinces = (topology or get_topology()).provinces
    left_out = set(inactive_powers)
    shown = dict(ownership)
    for prov, info in provinces.items():
        if prov in shown or not info.home_power or info.home_power in left_out:
            continue
        if info.type in (ProvinceType.SEA, ProvinceType.IMPASSABLE):
            continue
        if info.is_supply_center and ownership:
            continue
        shown[prov] = info.home_power
    return shown
