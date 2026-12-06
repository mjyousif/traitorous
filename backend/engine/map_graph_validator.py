"""Graph topology, adjacency symmetry, and reachability checks for Map Packs."""

from collections import deque

from domain.board import ProvinceType
from domain.map_pack import NodeLayer, ProvinceNodeDef
from domain.studio import MapValidationIssue


def _base_prov(target: str) -> str:
    return target.split("/", 1)[0].strip().upper()


def _split_target(target: str) -> tuple[str, str | None]:
    parts = target.strip().upper().split("/", 1)
    return parts[0], (parts[1] if len(parts) == 2 and parts[1] else None)


def _issue(
    bucket: list[MapValidationIssue],
    severity: str,
    code: str,
    message: str,
    province_id: str | None = None,
) -> None:
    bucket.append(
        MapValidationIssue(
            code=code,
            severity=severity,  # type: ignore[arg-type]
            message=message,
            province_id=province_id,
        )
    )


def _check_army_edges(
    pid: str,
    prov: ProvinceNodeDef,
    provs: dict[str, ProvinceNodeDef],
    errors: list[MapValidationIssue],
) -> None:
    for raw_nbr in prov.army_adj:
        nbr = _base_prov(raw_nbr)
        if nbr == pid:
            _issue(
                errors,
                "error",
                "SELF_ADJACENCY",
                f"Province '{pid}' cannot list itself in armyAdj.",
                pid,
            )
            continue
        target = provs.get(nbr)
        if not target:
            _issue(
                errors,
                "error",
                "UNKNOWN_ADJ_TARGET",
                f"Province '{pid}' armyAdj references unknown province '{nbr}'.",
                pid,
            )
            continue
        if target.type in (ProvinceType.SEA, ProvinceType.IMPASSABLE):
            _issue(
                errors,
                "error",
                "INVALID_ARMY_EDGE",
                f"Army edge from '{pid}' to {target.type.value} province '{nbr}' is invalid.",
                pid,
            )
            continue
        if pid not in {a.upper() for a in target.army_adj}:
            _issue(
                errors,
                "error",
                "ASYMMETRIC_ARMY_EDGE",
                f"Army adjacency '{pid}' -> '{nbr}' is not symmetric.",
                pid,
            )


def _check_fleet_edges(
    pid: str,
    prov: ProvinceNodeDef,
    provs: dict[str, ProvinceNodeDef],
    errors: list[MapValidationIssue],
) -> bool:
    has_sea_neighbor = False
    for coast_key, targets in prov.fleet_adj.items():
        if prov.coasts and coast_key not in prov.coasts:
            _issue(
                errors,
                "error",
                "UNKNOWN_COAST_KEY",
                f"Province '{pid}' fleetAdj references undeclared coast '{coast_key}'.",
                pid,
            )
        if not prov.coasts and coast_key != "":
            _issue(
                errors,
                "error",
                "UNEXPECTED_COAST_KEY",
                f"Province '{pid}' has no split coasts but defines fleetAdj['{coast_key}'].",
                pid,
            )
        for raw_nbr in targets:
            nbr, nbr_coast = _split_target(raw_nbr)
            if nbr == pid:
                _issue(
                    errors,
                    "error",
                    "SELF_ADJACENCY",
                    f"Province '{pid}' cannot list itself in fleetAdj.",
                    pid,
                )
                continue
            target = provs.get(nbr)
            if not target:
                _issue(
                    errors,
                    "error",
                    "UNKNOWN_ADJ_TARGET",
                    f"Province '{pid}' fleetAdj references unknown province '{nbr}'.",
                    pid,
                )
                continue
            if target.type in (ProvinceType.LAND, ProvinceType.IMPASSABLE):
                _issue(
                    errors,
                    "error",
                    "INVALID_FLEET_EDGE",
                    f"Fleet edge from '{pid}' to {target.type.value} province '{nbr}' is invalid.",
                    pid,
                )
                continue
            if target.type == ProvinceType.SEA:
                has_sea_neighbor = True
            if target.coasts and not nbr_coast:
                _issue(
                    errors,
                    "error",
                    "MISSING_TARGET_COAST",
                    f"Fleet edge '{pid}' -> '{nbr}' must specify a split coast on '{nbr}'.",
                    pid,
                )
            elif nbr_coast and nbr_coast not in target.coasts:
                _issue(
                    errors,
                    "error",
                    "UNKNOWN_TARGET_COAST",
                    f"Fleet edge '{pid}' -> '{nbr}/{nbr_coast}' references unknown coast.",
                    pid,
                )
            expected_back = f"{pid}/{coast_key}" if coast_key else pid
            back_targets = {t.upper() for t in target.fleet_adj.get(nbr_coast or "", [])}
            if expected_back not in back_targets:
                _issue(
                    errors,
                    "error",
                    "ASYMMETRIC_FLEET_EDGE",
                    f"Fleet adjacency '{pid}' -> '{raw_nbr}' is not symmetric.",
                    pid,
                )
    return has_sea_neighbor


def _check_connectivity(
    provs: dict[str, ProvinceNodeDef], warnings: list[MapValidationIssue]
) -> None:
    navigable = [pid for pid, p in provs.items() if p.type != ProvinceType.IMPASSABLE]
    if len(navigable) <= 1:
        return
    adj: dict[str, set[str]] = {pid: set() for pid in navigable}
    for pid in navigable:
        prov = provs[pid]
        for a in prov.army_adj:
            b = _base_prov(a)
            if b in adj:
                adj[pid].add(b)
                adj[b].add(pid)
        for targets in prov.fleet_adj.values():
            for t in targets:
                b = _base_prov(t)
                if b in adj:
                    adj[pid].add(b)
                    adj[b].add(pid)
    seen: set[str] = {navigable[0]}
    queue = deque([navigable[0]])
    while queue:
        cur = queue.popleft()
        for nxt in adj[cur]:
            if nxt not in seen:
                seen.add(nxt)
                queue.append(nxt)
    for pid in sorted(set(navigable) - seen):
        _issue(
            warnings,
            "warning",
            "DISCONNECTED_PROVINCE",
            f"Province '{pid}' is disconnected from the main board graph.",
            pid,
        )


def validate_topology_and_edges(
    nodes: NodeLayer,
    errors: list[MapValidationIssue],
    warnings: list[MapValidationIssue],
) -> None:
    """Validate province terrain rules, army/fleet symmetry, split coasts, and graph connectivity."""
    provs = nodes.provinces
    if not provs:
        _issue(errors, "error", "NO_PROVINCES", "Map must contain at least one province.")
        return

    for pid, prov in provs.items():
        if prov.type == ProvinceType.IMPASSABLE:
            if prov.is_supply_center:
                _issue(
                    errors,
                    "error",
                    "IMPASSABLE_SC",
                    f"Impassable province '{pid}' cannot be a supply center.",
                    pid,
                )
            if prov.army_adj or any(prov.fleet_adj.values()):
                _issue(
                    errors,
                    "error",
                    "IMPASSABLE_EDGES",
                    f"Impassable province '{pid}' cannot have adjacency edges.",
                    pid,
                )
            continue

        if prov.type == ProvinceType.SEA:
            if prov.is_supply_center or prov.home_power is not None:
                _issue(
                    errors,
                    "error",
                    "SEA_SUPPLY_CENTER",
                    f"Sea province '{pid}' cannot be a supply center or home province.",
                    pid,
                )
            if prov.army_adj:
                _issue(
                    errors,
                    "error",
                    "SEA_ARMY_ADJ",
                    f"Sea province '{pid}' cannot have army adjacencies.",
                    pid,
                )

        if prov.type == ProvinceType.LAND and (prov.coasts or any(prov.fleet_adj.values())):
            _issue(
                errors,
                "error",
                "LAND_FLEET_ADJ",
                f"Inland province '{pid}' cannot have coasts or fleet adjacencies.",
                pid,
            )

        _check_army_edges(pid, prov, provs, errors)
        has_sea_neighbor = _check_fleet_edges(pid, prov, provs, errors)
        if prov.type == ProvinceType.COAST and not has_sea_neighbor:
            _issue(
                warnings,
                "warning",
                "COAST_WITHOUT_SEA",
                f"Coastal province '{pid}' has no fleet adjacency to any SEA province.",
                pid,
            )

    _check_connectivity(provs, warnings)
