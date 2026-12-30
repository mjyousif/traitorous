"""Custom maps in the rules engine: a small one played from its first turn to a win, IDs that
read like order words, and loading a map without the engine.

`godip-bridge/internal/board` checks that `europe_1901` is the classical board, edge for edge.
"""

import subprocess

import pytest
from domain.board import PowerId, ProvinceType, Unit, UnitType, validate_power_id
from domain.game_state import GameState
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
from pydantic import BaseModel, ValidationError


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


def test_ids_that_read_like_order_words_are_ordinary_ids():
    """Orders reach the engine as fields, never as text, so no ID can be taken for a keyword."""
    names = {"VIA": "Hold", "CUT": "Support", "THE": "Convoy"}
    homes = {"VIA": "USA", "CUT": "UK"}
    nodes = NodeLayer(
        powers=[
            PowerIdentity(id=power, name=power, short_name=power, adjective=power)
            for power in homes.values()
        ],
        provinces={
            pid: ProvinceNodeDef(
                id=pid,
                name=name,
                type=ProvinceType.LAND,
                is_supply_center=True,
                home_power=homes.get(pid),
                army_adj=[other for other in names if other != pid],
            )
            for pid, name in names.items()
        },
        starting_units=[
            StartingUnitDef(id=f"{power}_A", power=power, unit_type=UnitType.ARMY, province=pid)
            for pid, power in homes.items()
        ],
    )
    topology = BoardTopology.from_map_pack(_aegean_pack()[0], nodes)
    units = topology.initial_units()
    orders = create_default_orders(units)
    orders["USA_A"] = orders["USA_A"].model_copy(
        update={"order_type": OrderType.MOVE, "target": "THE"}
    )
    result = adjudicate_turn(units, orders, {}, "Spring", 431, "Movement", topology=topology)
    assert {u.id: u.province for u in result.new_units} == {"USA_A": "THE", "UK_A": "CUT"}


def test_loading_a_map_starts_no_process(monkeypatch):
    """The engine starts with its first question, so serving maps needs none."""

    def refuse(*_args, **_kwargs):
        raise AssertionError("loading a map must not start a process")

    monkeypatch.setattr(subprocess, "Popen", refuse)
    topology = BoardTopology.from_map_pack(*_aegean_pack())
    assert topology.sea_neighbors
    assert topology.initial_units()
