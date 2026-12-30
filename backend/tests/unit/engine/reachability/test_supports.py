"""Supports a fleet is offered must not lean on that same fleet convoying the move (#770).

A fleet cannot both convoy an army and support it, so the rules engine refuses such a support:
the army would fail for want of a convoy. Every board is checked against that engine.
"""

import pytest
from domain.board import Unit, UnitType
from domain.orders import OrderType
from engine.godip.protocol import adjudicate
from engine.reachability import compute_unit_options
from engine.topology.registry import get_topology
from tests.unit.engine.adjudicator.helpers import _order

Pair = tuple[str, str | None]


def _unit(power: str, kind: str, province: str) -> Unit:
    unit_type = UnitType.ARMY if kind == "A" else UnitType.FLEET
    return Unit(
        id=f"{power}_{kind}_{province}", power=power, unit_type=unit_type, province=province
    )


def _engine_supports(units: list[Unit]) -> dict[str, set[Pair]]:
    """(supported province, target province or None for a hold) the engine allows, by unit id."""
    topology = get_topology()
    out: dict[str, set[Pair]] = {unit.id: set() for unit in units}
    for supported in units:
        for target in topology.provinces:
            orders = [_order(u, OrderType.SUPPORT, target, aux=supported.province) for u in units]
            outcomes = adjudicate(topology, units, orders, {}, "Spring", 1901, "Movement").units
            pair = (supported.province, None if target == supported.province else target)
            for unit in units:
                if outcomes[unit.id].legal:
                    out[unit.id].add(pair)
    return out


def _our_supports(units: list[Unit]) -> dict[str, set[Pair]]:
    options = compute_unit_options(units, {}, "Movement")
    out: dict[str, set[Pair]] = {}
    for unit in units:
        pairs: set[Pair] = set()
        for option in options[unit.id].valid_supports:
            if option.hold:
                pairs.add((option.province, None))
            pairs.update((option.province, move) for move in option.moves)
        out[unit.id] = pairs
    return out


BOARDS = {
    "mao_spa": [_unit("FRANCE", "F", "MAO"), _unit("FRANCE", "A", "SPA")],
    "mao_spa_wes": [
        _unit("FRANCE", "F", "MAO"),
        _unit("FRANCE", "A", "SPA"),
        _unit("FRANCE", "F", "WES"),
    ],
    "bot_stp": [_unit("RUSSIA", "F", "BOT"), _unit("RUSSIA", "A", "STP")],
    "aeg_bul": [_unit("TURKEY", "F", "AEG"), _unit("TURKEY", "A", "BUL")],
    "bla_bul_foreign": [_unit("RUSSIA", "F", "BLA"), _unit("TURKEY", "A", "BUL")],
    "eng_bre": [_unit("FRANCE", "F", "ENG"), _unit("FRANCE", "A", "BRE")],
}


@pytest.mark.parametrize("board", sorted(BOARDS))
def test_supports_match_the_engine(board: str):
    units = BOARDS[board]
    assert _our_supports(units) == _engine_supports(units)


def test_fleet_is_not_offered_a_support_only_its_own_convoy_makes_possible():
    supports = _our_supports(BOARDS["mao_spa"])["FRANCE_F_MAO"]
    assert ("SPA", "NAF") not in supports
    assert ("SPA", "BRE") not in supports
    assert {("SPA", "GAS"), ("SPA", "POR")} <= supports


def test_another_fleets_chain_makes_the_support_legal_again():
    supports = _our_supports(BOARDS["mao_spa_wes"])
    assert ("SPA", "NAF") in supports["FRANCE_F_MAO"]
    # WES is the only chain to Tunis, so WES cannot support that move itself.
    assert ("SPA", "TUN") not in supports["FRANCE_F_WES"]
    assert ("SPA", "NAF") in supports["FRANCE_F_WES"]


def test_army_still_sees_every_convoy_destination():
    """Only the supporter's view changes: the army's own convoy options keep every fleet."""
    options = compute_unit_options(BOARDS["mao_spa"], {}, "Movement")
    assert {"NAF", "BRE"} <= set(options["FRANCE_A_SPA"].potential_convoys)
