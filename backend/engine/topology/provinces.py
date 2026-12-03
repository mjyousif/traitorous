"""Default map topology & starting positions (compatibility helpers for europe_1901)."""

from domain.board import PowerId, ProvinceInfo, Unit
from domain.ids import DEFAULT_MAP_ID
from engine.topology.registry import get_topology


def _default_provinces() -> dict[str, ProvinceInfo]:
    return get_topology(DEFAULT_MAP_ID).provinces


PROVINCES: dict[str, ProvinceInfo] = _default_provinces()


def get_initial_1901_units() -> list[Unit]:
    """Return fresh initial units for the default 1901 map."""
    return get_topology(DEFAULT_MAP_ID).initial_units()


def get_initial_ownership() -> dict[str, PowerId]:
    """Return initial supply-center ownership keyed by province code."""
    return get_topology(DEFAULT_MAP_ID).initial_ownership()
