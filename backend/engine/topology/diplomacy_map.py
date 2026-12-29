"""Synthesize and register in-memory `diplomacy.engine.map.Map` definitions from Map Packs."""

import collections
import hashlib
import os
import tempfile

from diplomacy.engine.map import CONVOYS_PATH_CACHE, MAP_CACHE, Map
from diplomacy.utils.convoy_paths import (
    COAST_TYPES,
    MAX_CONVOY_LENGTH,
    _get_convoy_paths,
)
from domain.board import ProvinceType
from domain.map_pack import MapManifest, NodeLayer, ProvinceNodeDef


def normalize_map_alias(name: str) -> str:
    """Normalize a province or power label for dpjudge `.map` syntax."""
    return " ".join(name.replace("=", "-").split())


def normalize_power_adjective(adjective: str, fallback: str = "") -> str:
    """Normalize a power's adjective token exactly as compiled into `.map` files."""
    return normalize_map_alias(adjective).upper().replace(" ", "_") or fallback


_safe_alias_label = normalize_map_alias


def _format_coast_abuts(
    pid: str,
    prov: ProvinceNodeDef,
    provinces: dict[str, ProvinceNodeDef],
) -> list[str]:
    """Emit dpjudge ABUTS lines for a COAST province with or without split coasts."""
    lines: list[str] = []
    army_set = {a.upper() for a in prov.army_adj}

    if prov.coasts:
        all_water: set[str] = set()
        for coast in prov.coasts:
            coast_up = coast.upper()
            targets = sorted({t.upper() for t in prov.fleet_adj.get(coast, []) if t})
            for target in targets:
                base = target.split("/", 1)[0]
                t_prov = provinces.get(base)
                if t_prov and t_prov.type == ProvinceType.SEA:
                    all_water.add(base)
            lines.append(f"COAST {pid}/{coast_up} ABUTS {' '.join(targets)}".rstrip())

        base_targets = sorted(army_set | all_water)
        lines.append(f"COAST {pid.lower()} ABUTS {' '.join(base_targets)}".rstrip())
        return lines

    fleet_entries = [t.upper() for t in prov.fleet_adj.get("", []) if t]
    fleet_by_base: dict[str, list[str]] = {}
    for entry in fleet_entries:
        base = entry.split("/", 1)[0]
        fleet_by_base.setdefault(base, []).append(entry)

    tokens: list[str] = []
    for base in sorted(army_set | set(fleet_by_base)):
        f_list = fleet_by_base.get(base, [])
        in_army = base in army_set
        if any("/" in f for f in f_list):
            tokens.extend(sorted(f_list))
            continue
        if in_army and f_list:
            tokens.append(base)
        elif in_army:
            target_prov = provinces.get(base)
            if target_prov and target_prov.type == ProvinceType.COAST:
                tokens.append(base.lower())
            else:
                tokens.append(base)
        else:
            target_prov = provinces.get(base)
            if target_prov and target_prov.type == ProvinceType.COAST:
                tokens.append(base.title())
            else:
                tokens.append(base)

    lines.append(f"COAST {pid} ABUTS {' '.join(tokens)}".rstrip())
    return lines


def compile_map_text(manifest: MapManifest, nodes: NodeLayer) -> str:
    """Compile a Map Pack manifest and NodeLayer into dpjudge `.map` text."""
    provinces = nodes.provinces
    lines: list[str] = [
        f"VICTORY {manifest.victory_centers}",
        f"BEGIN {manifest.start_season.upper()} {manifest.start_year} MOVEMENT",
        "",
    ]

    units_by_power: dict[str, list[str]] = {p.id: [] for p in nodes.powers}
    for u in nodes.starting_units:
        loc = f"{u.province}/{u.coast}" if u.coast else u.province
        units_by_power.setdefault(u.power, []).append(f"{u.unit_type.value} {loc}")

    for power in nodes.powers:
        homes = sorted(
            pid
            for pid, prov in provinces.items()
            if prov.is_supply_center and prov.home_power == power.id
        )
        adj = _safe_alias_label(power.adjective).upper().replace(" ", "_") or power.id
        lines.append(f"{power.id} ({adj}) {' '.join(homes)}".rstrip())
        lines.extend(units_by_power.get(power.id, []))
        lines.append("")

    neutral_scs = sorted(
        pid for pid, prov in provinces.items() if prov.is_supply_center and prov.home_power is None
    )
    lines.append(f"UNOWNED {' '.join(neutral_scs)}".rstrip())
    lines.append("")

    # Province aliases (and split-coast aliases)
    for pid in sorted(provinces):
        prov = provinces[pid]
        label = _safe_alias_label(prov.name)
        lines.append(f"{label} = {pid.lower()}")
        for coast in prov.coasts:
            lines.append(f"{label} ({coast.lower()}) = {pid.lower()}/{coast.lower()}")
    lines.append("")

    # Adjacencies
    for pid in sorted(provinces):
        prov = provinces[pid]
        if prov.type == ProvinceType.SEA:
            targets = sorted({t.upper() for t in prov.fleet_adj.get("", []) if t})
            lines.append(f"WATER {pid} ABUTS {' '.join(targets)}".rstrip())
        elif prov.type == ProvinceType.LAND:
            targets = sorted({a.upper() for a in prov.army_adj if a})
            lines.append(f"LAND {pid} ABUTS {' '.join(targets)}".rstrip())
        elif prov.type == ProvinceType.IMPASSABLE:
            targets = sorted({a.upper() for a in prov.army_adj if a})
            lines.append(f"SHUT {pid} ABUTS {' '.join(targets)}".rstrip())
        elif prov.type == ProvinceType.COAST:
            lines.extend(_format_coast_abuts(pid, prov, provinces))

    return "\n".join(lines) + "\n"


class _NoProgress:
    """Stands in for the progress queue `_get_convoy_paths` reports to."""

    def put(self, _item: int) -> None:
        pass


def build_convoy_paths(map_obj: Map, max_convoy_length: int) -> dict[int, list]:
    """Every convoy path on `map_obj`, bucketed by fleet count as `diplomacy` expects.

    The library's own `_build_convoy_paths_cache` forks a process pool, a Manager and a progress
    thread. Forked from the backend, which already runs other threads, a worker can inherit a held
    lock and never exit; the pool's cleanup then waits on it on the event loop and the whole server
    stops answering (seen on Linux CI). The search itself takes milliseconds, so it runs here,
    in-process, with the library's own per-coast search.
    """
    coasts = [
        loc.upper()
        for loc in map_obj.locs
        if map_obj.area_type(loc) in COAST_TYPES and "/" not in loc
    ]
    buckets: dict[int, list] = collections.OrderedDict(
        (i, []) for i in range(1, len(map_obj.locs) + 1)
    )
    for coast in coasts:
        for start, fleets, dests in _get_convoy_paths(
            map_obj, coast, max_convoy_length, _NoProgress()
        ):
            buckets[len(fleets)].append((start, fleets, dests))
    return buckets


def load_diplomacy_map_from_text(map_text: str, *, prefix: str = "traitorous_") -> Map:
    """Compile dpjudge `.map` text into a `diplomacy.engine.map.Map` via a cleaned-up temp file."""
    fd, tmp_path = tempfile.mkstemp(prefix=prefix, suffix=".map")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            handle.write(map_text)
        return Map(tmp_path, use_cache=False)
    finally:
        if os.path.exists(tmp_path):
            os.remove(tmp_path)


def register_diplomacy_map(manifest: MapManifest, nodes: NodeLayer) -> str:
    """Compile, validate, and register an in-memory `diplomacy.Map`, returning its cache key."""
    map_text = compile_map_text(manifest, nodes)
    digest = hashlib.sha256(map_text.encode("utf-8")).hexdigest()[:12]
    cache_key = f"traitorous:{manifest.id}:{digest}"
    if cache_key in MAP_CACHE:
        return cache_key

    map_obj = load_diplomacy_map_from_text(map_text, prefix=f"{manifest.id}_")

    if map_obj.error:
        raise ValueError(
            f"Compiled diplomacy map for '{manifest.id}' is invalid: {'; '.join(map_obj.error)}"
        )

    convoy_paths = build_convoy_paths(map_obj, MAX_CONVOY_LENGTH)
    map_obj.name = cache_key
    map_obj.convoy_paths = convoy_paths
    CONVOYS_PATH_CACHE[cache_key] = convoy_paths
    MAP_CACHE[cache_key] = map_obj
    return cache_key
