"""Single source of truth for Winter Adjustments build slots, quotas, selection, and coast rules."""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from typing import Any

from domain.board import PowerId, ProvinceInfo, ProvinceType, Unit, UnitType, validate_power_id
from domain.orders import Order, OrderType

BUILD_SLOT_PREFIX = "BUILD_"


def build_slot_id(power: PowerId, province: str) -> str:
    """Canonical Winter Adjustments build-slot order key (`BUILD_<POWER>_<PROVINCE>`)."""
    return f"{BUILD_SLOT_PREFIX}{power}_{province}"


def parse_build_slot(slot_id: str) -> tuple[str, str] | None:
    """Split `BUILD_<POWER>_<PROVINCE>` into `(power_raw, province)`, or None."""
    if not slot_id.startswith(BUILD_SLOT_PREFIX):
        return None
    rest = slot_id.removeprefix(BUILD_SLOT_PREFIX)
    if "_" not in rest:
        return None
    pwr, prov = rest.rsplit("_", 1)
    return pwr, prov


def build_slot_province(slot_id: str) -> str | None:
    """The home center a build slot (`BUILD_<POWER>_<PROVINCE>`) is for."""
    parsed = parse_build_slot(slot_id)
    return (parsed[1] or None) if parsed else None


def build_slot_power(slot_id: str) -> PowerId | None:
    """The power a build slot (`BUILD_<POWER>_<PROVINCE>`) belongs to, whatever an order claims."""
    parsed = parse_build_slot(slot_id)
    if not parsed:
        return None
    try:
        return validate_power_id(parsed[0])
    except ValueError:
        return None


def default_build_slot(power: PowerId, home: str) -> Order:
    """Default unconfirmed WAIVE slot for an open home supply center in Adjustments."""
    return Order(
        unit_id=build_slot_id(power, home),
        power=power,
        unit_type=UnitType.ARMY,
        origin=home,
        order_type=OrderType.WAIVE,
        is_explicit=False,
    )


@dataclass(frozen=True, slots=True)
class PowerAdjustmentAllowance:
    """What `power` owes or may build during an Adjustments phase."""

    count: int
    homes: tuple[str, ...]

    @property
    def disbands_needed(self) -> int:
        return abs(self.count) if self.count < 0 else 0

    @property
    def max_builds(self) -> int:
        return min(self.count, len(self.homes)) if self.count > 0 and self.homes else 0

    @property
    def has_adjustment(self) -> bool:
        return self.disbands_needed > 0 or self.max_builds > 0


def adjustment_allowance(
    builds: Mapping[str, Any] | None, power: PowerId
) -> PowerAdjustmentAllowance:
    """Extract `PowerAdjustmentAllowance` for `power` from `game.builds`."""
    b_info = (builds or {}).get(power)
    if not isinstance(b_info, Mapping):
        return PowerAdjustmentAllowance(count=0, homes=())
    count = int(b_info.get("count", 0) or 0)
    raw_homes = b_info.get("homes") or ()
    return PowerAdjustmentAllowance(count=count, homes=tuple(raw_homes))


def select_disband_orders(
    units: Iterable[Unit], orders: Mapping[str, Order], power: PowerId
) -> list[Order]:
    """Return all DISBAND orders currently assigned to `power`'s units."""
    out: list[Order] = []
    for u in units:
        if u.power != power:
            continue
        order = orders.get(u.id)
        if order is not None and order.order_type == OrderType.DISBAND:
            out.append(order)
    return out


def select_build_orders(
    unit_ids: set[str],
    orders: Mapping[str, Order],
    power: PowerId,
    homes: Iterable[str] = (),
    *,
    require_in_homes: bool = False,
    require_prefix: bool = False,
) -> list[Order]:
    """Return BUILD orders for `power`, ordered with canonical `BUILD_<POWER>_<HOME>` slots first."""
    home_list = list(homes)
    home_set = set(home_list)
    seen: set[str] = set()
    selected: list[Order] = []
    for home in home_list:
        slot_id = build_slot_id(power, home)
        order = orders.get(slot_id)
        if order is not None and order.order_type == OrderType.BUILD and order.power == power:
            selected.append(order)
            seen.add(slot_id)
    for key, order in orders.items():
        if key in unit_ids or key in seen:
            continue
        if order.power != power or order.order_type != OrderType.BUILD:
            continue
        if require_prefix and not key.startswith(BUILD_SLOT_PREFIX):
            continue
        if require_in_homes and order.origin not in home_set:
            continue
        selected.append(order)
        seen.add(key)
    return selected


def sort_by_pick_priority(orders: list[Order], *, keep_first: bool = True) -> list[Order]:
    """Sort adjustment orders by `(is_explicit, picked_seq)` priority.

    - `keep_first=True`: most-recent explicit picks first (adjudicator selection).
    - `keep_first=False`: non-explicit & oldest picks first (LRU reversion/capping).
    """
    if keep_first:
        return sorted(orders, key=lambda o: (not o.is_explicit, -o.picked_seq))
    return sorted(orders, key=lambda o: (o.is_explicit, o.picked_seq))


def validate_fleet_build_location(
    prov: ProvinceInfo | None, home: str, coast: str | None
) -> str | None:
    """Validate building a fleet in `home` with optional `coast`; return an error string or None."""
    if prov is None or prov.type != ProvinceType.COAST:
        return f"Cannot build a Fleet in inland province {home}."
    if prov.coasts:
        if not coast or coast not in prov.coasts:
            return f"Fleet build in {home} requires a valid coast ({', '.join(prov.coasts)})."
    elif coast:
        return f"{home} does not have multiple coasts."
    return None
