"""Parity and synthetic custom-map tests for dynamic `diplomacy.Map` synthesis."""

import pytest
from diplomacy.engine.map import Map
from domain.board import PowerId, ProvinceType, Unit, UnitType, validate_power_id
from domain.game_state import GameState
from domain.ids import DEFAULT_MAP_ID
from domain.map_pack import (
    MapLayerRefs,
    MapManifest,
    MapViewBox,
    NodeLayer,
    PowerIdentity,
    ProvinceNodeDef,
    StartingUnitDef,
)
from domain.orders import Order, OrderType, SimulationResult
from engine.adjudicator.resolver import adjudicate_turn
from engine.order_utils import build_slot_power, create_default_orders
from engine.topology.board import BoardTopology
from engine.topology.registry import get_topology
from pydantic import BaseModel, ValidationError


def test_europe_1901_dynamic_map_matches_standard_map():
    """Compiled `europe_1901` topology must match `diplomacy.Map('standard')` identically."""
    topo = get_topology(DEFAULT_MAP_ID)
    std = Map("standard")
    dyn = Map(topo.diplomacy_map_name)

    assert sorted(dyn.powers) == sorted(std.powers)
    assert dyn.victory == [topo.victory_centers]
    assert {p: sorted(std.homes[p]) for p in std.powers} == {
        p: sorted(dyn.homes[p]) for p in dyn.powers
    }
    assert sorted(dyn.scs) == sorted(std.scs)
    assert {p: sorted(std.units[p]) for p in std.powers} == {
        p: sorted(dyn.units[p]) for p in dyn.powers
    }

    assert set(std.abuts_cache) == set(dyn.abuts_cache)
    diffs = [loc for loc in std.abuts_cache if std.abuts_cache[loc] != dyn.abuts_cache[loc]]
    assert diffs == []
    assert set(std.convoy_paths) == set(dyn.convoy_paths)


def _aegean_pack() -> tuple[MapManifest, NodeLayer]:
    manifest = MapManifest(
        id="aegean_test",
        name="Aegean 431 BC",
        view_box=MapViewBox(width=600, height=400),
        victory_centers=5,
        start_season="Spring",
        start_year=431,
        layers=MapLayerRefs(nodes="nodes.json", geometry="geometry.json", style="style.json"),
    )
    nodes = NodeLayer(
        powers=[
            PowerIdentity(id="ATHENS", name="Athens", short_name="Athens", adjective="Athenian"),
            PowerIdentity(id="SPARTA", name="Sparta", short_name="Sparta", adjective="Spartan"),
            PowerIdentity(
                id="HOLY_ROMAN",
                name="Holy Roman",
                short_name="Holy Roman",
                adjective="Imperial",
            ),
        ],
        provinces={
            "ATH": ProvinceNodeDef(
                id="ATH",
                name="Attica",
                type=ProvinceType.COAST,
                is_supply_center=True,
                home_power="ATHENS",
                army_adj=["BOE", "COR"],
                fleet_adj={"": ["BOE", "COR/SC", "AEG"]},
            ),
            "BOE": ProvinceNodeDef(
                id="BOE",
                name="Boeotia",
                type=ProvinceType.COAST,
                is_supply_center=True,
                army_adj=["ATH", "COR", "OLY"],
                fleet_adj={"": ["ATH", "COR/NC", "AEG"]},
            ),
            "COR": ProvinceNodeDef(
                id="COR",
                name="Corinth",
                type=ProvinceType.COAST,
                is_supply_center=True,
                home_power="SPARTA",
                coasts=["NC", "SC"],
                army_adj=["ATH", "BOE", "SPA", "DEL", "OLY"],
                fleet_adj={"NC": ["BOE", "AEG"], "SC": ["ATH", "AEG", "SPA"]},
            ),
            "DEL": ProvinceNodeDef(
                id="DEL",
                name="Delphi",
                type=ProvinceType.LAND,
                army_adj=["COR"],
            ),
            "SPA": ProvinceNodeDef(
                id="SPA",
                name="Laconia",
                type=ProvinceType.COAST,
                is_supply_center=True,
                home_power="SPARTA",
                army_adj=["COR", "ROM"],
                fleet_adj={"": ["COR/SC", "AEG"]},
            ),
            "ROM": ProvinceNodeDef(
                id="ROM",
                name="Rome",
                type=ProvinceType.LAND,
                is_supply_center=True,
                home_power="HOLY_ROMAN",
                army_adj=["SPA", "MIL", "ISL"],
            ),
            "MIL": ProvinceNodeDef(
                id="MIL",
                name="Milan",
                type=ProvinceType.LAND,
                is_supply_center=True,
                home_power="HOLY_ROMAN",
                army_adj=["ROM", "OLY"],
            ),
            "ISL": ProvinceNodeDef(
                id="ISL",
                name="Delos",
                type=ProvinceType.COAST,
                is_supply_center=True,
                army_adj=["ROM"],
                fleet_adj={"": ["AEG"]},
            ),
            "AEG": ProvinceNodeDef(
                id="AEG",
                name="Aegean Sea",
                type=ProvinceType.SEA,
                fleet_adj={"": ["ATH", "BOE", "COR/NC", "COR/SC", "SPA", "ISL"]},
            ),
            "OLY": ProvinceNodeDef(
                id="OLY",
                name="Mount Olympus",
                type=ProvinceType.IMPASSABLE,
            ),
        },
        starting_units=[
            StartingUnitDef(
                id="ATH_A_ATH", power="ATHENS", unit_type=UnitType.ARMY, province="ATH"
            ),
            StartingUnitDef(
                id="ATH_F_AEG", power="ATHENS", unit_type=UnitType.FLEET, province="AEG"
            ),
            StartingUnitDef(
                id="SPA_A_COR", power="SPARTA", unit_type=UnitType.ARMY, province="COR"
            ),
            StartingUnitDef(
                id="SPA_F_SPA", power="SPARTA", unit_type=UnitType.FLEET, province="SPA"
            ),
            StartingUnitDef(
                id="HOL_A_ROM", power="HOLY_ROMAN", unit_type=UnitType.ARMY, province="ROM"
            ),
        ],
    )
    return manifest, nodes


def test_custom_3_power_map_lifecycle_convoy_retreat_build_and_victory():
    """Exercise convoy, split-coast movement, retreat, underscored BUILD_HOLY_ROMAN_* and 5-SC win."""
    manifest, nodes = _aegean_pack()
    topo = BoardTopology.from_map_pack(manifest, nodes)

    assert topo.powers == ("ATHENS", "SPARTA", "HOLY_ROMAN")
    assert topo.victory_centers == 5
    assert topo.start_year == 431

    # Spring 431 Movement: ATH army convoys ATH -> ISL, while SPA takes BOE with 1v0
    # Wait: test convoy + retreat: ATH_A_ATH -> ISL via AEG; HOL_A_MIL(none), HOL_A_ROM holds,
    # Wait let's dislodge SPA_A_COR with ATH? Give ATH another army in BOE to support -> COR!
    state = GameState(
        game_id="aegean_live",
        map_id=manifest.id,
        season="Spring",
        year=431,
        phase="Movement",
        units=[
            Unit(id="ATH_A_ATH", power="ATHENS", unit_type=UnitType.ARMY, province="ATH"),
            Unit(id="ATH_A_BOE", power="ATHENS", unit_type=UnitType.ARMY, province="BOE"),
            Unit(id="ATH_F_AEG", power="ATHENS", unit_type=UnitType.FLEET, province="AEG"),
            Unit(id="SPA_A_COR", power="SPARTA", unit_type=UnitType.ARMY, province="COR"),
            Unit(id="SPA_F_SPA", power="SPARTA", unit_type=UnitType.FLEET, province="SPA"),
            Unit(id="HOL_A_MIL", power="HOLY_ROMAN", unit_type=UnitType.ARMY, province="MIL"),
        ],
        ownership={pid: p.home_power for pid, p in topo.provinces.items() if p.home_power},
        orders={},
    )
    state.ownership["BOE"] = "ATHENS"
    # ATH_A_BOE moves to COR supported by ATH_A_ATH (2v1) to dislodge SPA_A_COR -> Fall Retreats!
    # Wait also test AEG convoying in Fall: first Spring dislodge SPA_A_COR while HOL_A_MIL moves to ROM
    state.orders = create_default_orders(state.units)
    state.orders["ATH_A_BOE"] = Order(
        unit_id="ATH_A_BOE",
        power="ATHENS",
        unit_type=UnitType.ARMY,
        origin="BOE",
        order_type=OrderType.MOVE,
        target="COR",
        is_explicit=True,
    )
    state.orders["ATH_A_ATH"] = Order(
        unit_id="ATH_A_ATH",
        power="ATHENS",
        unit_type=UnitType.ARMY,
        origin="ATH",
        order_type=OrderType.SUPPORT,
        aux_unit_origin="BOE",
        target="COR",
        is_explicit=True,
    )
    state.orders["SPA_F_SPA"] = Order(
        unit_id="SPA_F_SPA",
        power="SPARTA",
        unit_type=UnitType.FLEET,
        origin="SPA",
        order_type=OrderType.MOVE,
        target="COR",
        target_coast="SC",
        is_explicit=True,
    )

    def _run_phase() -> SimulationResult:
        return adjudicate_turn(
            state.units,
            state.orders,
            state.ownership,
            state.season,
            state.year,
            state.phase,
            state.retreats,
            topology=topo,
        )

    spring_res = _run_phase()
    assert spring_res.next_phase == "Retreats"
    assert spring_res.retreats is not None and "A COR" in spring_res.retreats["SPARTA"]
    state.units = spring_res.new_units
    state.ownership = spring_res.new_ownership
    state.season = spring_res.next_season or state.season
    state.phase = spring_res.next_phase or state.phase
    state.retreats = spring_res.retreats

    # Disband dislodged SPA_A_COR -> moves to Fall 431 Movement
    state.orders = {
        "SPA_A_COR": Order(
            unit_id="SPA_A_COR",
            power="SPARTA",
            unit_type=UnitType.ARMY,
            origin="COR",
            order_type=OrderType.DISBAND,
            is_explicit=True,
        )
    }
    retreat_res = _run_phase()
    assert retreat_res.next_season == "Fall"
    assert retreat_res.next_phase == "Movement"
    state.units = retreat_res.new_units
    state.season = "Fall"
    state.phase = "Movement"
    state.retreats = None

    # Fall 431: ATH_A_ATH convoys to ISL via AEG while HOL_A_MIL waits so HOLY_ROMAN earns a build in ROM
    state.orders = create_default_orders(state.units)
    state.orders["ATH_A_ATH"] = Order(
        unit_id="ATH_A_ATH",
        power="ATHENS",
        unit_type=UnitType.ARMY,
        origin="ATH",
        order_type=OrderType.MOVE,
        target="ISL",
        via_convoy=True,
        is_explicit=True,
    )
    state.orders["ATH_F_AEG"] = Order(
        unit_id="ATH_F_AEG",
        power="ATHENS",
        unit_type=UnitType.FLEET,
        origin="AEG",
        order_type=OrderType.CONVOY,
        aux_unit_origin="ATH",
        target="ISL",
        is_explicit=True,
    )
    state.orders["HOL_A_MIL"] = Order(
        unit_id="HOL_A_MIL",
        power="HOLY_ROMAN",
        unit_type=UnitType.ARMY,
        origin="MIL",
        order_type=OrderType.HOLD,
        is_explicit=True,
    )
    # Give ATH ownership of SPA before checking? Wait: ISL + ATH + BOE + COR = 4 SCs, give ROM owned by HOLY_ROMAN -> HOLY_ROMAN has 2 SCs & 1 unit -> Winter build in ROM!
    state.ownership["ROM"] = "HOLY_ROMAN"
    fall_res = _run_phase()
    assert (
        fall_res.winner is None
    )  # ATHENS has 3 SCs (ATH, COR, ISL) if BOE lost? BOE had a unit earlier so ATH=4, < 5
    assert fall_res.next_phase == "Adjustments"
    assert fall_res.builds is not None
    assert fall_res.builds["HOLY_ROMAN"]["count"] == 1
    assert "ROM" in fall_res.builds["HOLY_ROMAN"]["homes"]

    state.units = fall_res.new_units
    state.ownership = fall_res.new_ownership
    state.season = "Winter"
    state.phase = "Adjustments"
    state.builds = fall_res.builds

    assert build_slot_power("BUILD_HOLY_ROMAN_ROM") == "HOLY_ROMAN"
    state.orders = {
        "BUILD_HOLY_ROMAN_ROM": Order(
            unit_id="BUILD_HOLY_ROMAN_ROM",
            power="HOLY_ROMAN",
            unit_type=UnitType.ARMY,
            origin="ROM",
            order_type=OrderType.BUILD,
            is_explicit=True,
        )
    }
    winter_res = _run_phase()
    assert any(u.power == "HOLY_ROMAN" and u.province == "ROM" for u in winter_res.new_units)
    assert winter_res.next_season == "Spring"
    assert winter_res.next_year == 432

    # Finally verify victory at 5 SCs (`victoryCenters=5`, NOT 18!)
    state.units = [u for u in winter_res.new_units if u.province != "SPA"]
    state.ownership = winter_res.new_ownership
    state.ownership.update({"ATH": "ATHENS", "BOE": "ATHENS", "COR": "ATHENS", "ISL": "ATHENS"})
    state.units.append(
        Unit(id="ATH_A_SPA", power="ATHENS", unit_type=UnitType.ARMY, province="SPA")
    )
    state.season = "Fall"
    state.year = 432
    state.phase = "Movement"
    state.builds = None
    state.orders = create_default_orders(state.units)
    win_res = _run_phase()
    assert win_res.winner == "ATHENS"


class _PowerHolder(BaseModel):
    power: PowerId


@pytest.mark.parametrize("bad_power", ["", "9KING", "bad-power!", "a b", "X" * 33])
def test_invalid_power_ids_rejected(bad_power: str):
    with pytest.raises((ValueError, ValidationError)):
        validate_power_id(bad_power)
    with pytest.raises(ValidationError):
        _PowerHolder(power=bad_power)


def _canonical_convoy_paths(buckets) -> dict[int, list]:
    """Convoy-path buckets with their sets sorted, so two builds compare equal."""
    return {
        size: sorted((start, sorted(fleets), sorted(dests)) for start, fleets, dests in paths)
        for size, paths in buckets.items()
        if paths
    }


def test_europe_1901_convoy_paths_match_the_librarys_standard_cache():
    """The in-process build finds exactly the paths `diplomacy` ships for the standard map."""
    from diplomacy.utils.convoy_paths import MAX_CONVOY_LENGTH
    from engine.topology.diplomacy_map import build_convoy_paths

    standard = Map("standard")
    assert _canonical_convoy_paths(
        build_convoy_paths(standard, MAX_CONVOY_LENGTH)
    ) == _canonical_convoy_paths(standard.convoy_paths)


def test_registering_a_map_starts_no_processes_or_threads(monkeypatch):
    """A forked worker can hang forever in a threaded server, so the build must stay in-process."""
    import multiprocessing
    import threading

    from engine.topology import diplomacy_map
    from storage import map_store

    def refuse(*_args, **_kwargs):
        raise AssertionError("registering a map must not start processes or threads")

    monkeypatch.setattr(multiprocessing, "Pool", refuse)
    monkeypatch.setattr(multiprocessing, "Manager", refuse)
    monkeypatch.setattr(threading.Thread, "start", refuse)
    # Fresh caches, so the map is really built rather than found.
    monkeypatch.setattr(diplomacy_map, "MAP_CACHE", {})
    monkeypatch.setattr(diplomacy_map, "CONVOYS_PATH_CACHE", {})

    store = map_store.get_map_store()
    key = diplomacy_map.register_diplomacy_map(
        store.get_manifest(DEFAULT_MAP_ID), store.get_nodes(DEFAULT_MAP_ID)
    )
    assert diplomacy_map.MAP_CACHE[key].convoy_paths[1]
