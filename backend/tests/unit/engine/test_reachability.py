"""Unit tests for backend-authoritative reachability: moves, convoys, sea paths, and supports."""

from domain.board import Unit, UnitType
from domain.ids import DEFAULT_MAP_ID
from domain.orders import Order, OrderType
from engine.reachability import compute_unit_options
from engine.reachability.sea_graph import has_sea_path_through, sea_neighbors
from engine.topology.registry import get_topology


def _brute_simple_path(
    origin_coast: str, target_coast: str, via_sea: str, allowed_seas: set[str]
) -> bool:
    """Reference DFS over simple paths in `allowed_seas` to check `has_sea_path_through` against."""
    topo = get_topology(DEFAULT_MAP_ID)
    if origin_coast == target_coast or via_sea not in allowed_seas:
        return False
    starts = set(topo.seas_by_coast.get(origin_coast, ())) & allowed_seas
    ends = set(topo.seas_by_coast.get(target_coast, ())) & allowed_seas

    def dfs(cur: str, seen: set[str], hit_via: bool) -> bool:
        if cur in ends and hit_via:
            return True
        for nb in sea_neighbors(cur, topo):
            if nb in allowed_seas and nb not in seen:
                if dfs(nb, seen | {nb}, hit_via or nb == via_sea):
                    return True
        return False

    return any(dfs(s, {s}, s == via_sea) for s in starts)


def test_direct_moves_and_split_coasts():
    units = [
        Unit(id="FRA_A_PAR", power="FRANCE", unit_type=UnitType.ARMY, province="PAR"),
        Unit(id="FRA_F_MAO", power="FRANCE", unit_type=UnitType.FLEET, province="MAO"),
        Unit(
            id="RUS_F_STP",
            power="RUSSIA",
            unit_type=UnitType.FLEET,
            province="STP",
            coast="SC",
        ),
    ]
    opts = compute_unit_options(units, {}, "Movement")
    assert set(opts["FRA_A_PAR"].direct_moves) == {"PIC", "BUR", "GAS", "BRE"}
    assert "SPA/NC" in opts["FRA_F_MAO"].direct_moves
    assert "SPA/SC" in opts["FRA_F_MAO"].direct_moves
    assert "BOT" in opts["RUS_F_STP"].direct_moves
    assert "BAR" not in opts["RUS_F_STP"].direct_moves


def test_retreats_adjustments_and_won_games():
    dislodged = Unit(
        id="FRA_A_PAR",
        power="FRANCE",
        unit_type=UnitType.ARMY,
        province="PAR",
        is_dislodged=True,
    )
    standing = Unit(id="GER_A_PAR", power="GERMANY", unit_type=UnitType.ARMY, province="PAR")
    retreats = {"FRANCE": {"A PAR": ["GAS", "PIC"]}}
    ret_opts = compute_unit_options([dislodged, standing], {}, "Retreats", retreats=retreats)
    assert list(ret_opts) == ["FRA_A_PAR"]
    assert ret_opts["FRA_A_PAR"].direct_moves == ["GAS", "PIC"]

    assert compute_unit_options([standing], {}, "Adjustments") == {}
    assert compute_unit_options([standing], {}, "Movement", winner="FRANCE") == {}


def test_army_convoy_destinations_and_adjacent_via_convoy():
    """Active convoys turn green (including adjacent swap-via-convoy coasts); others stay potential."""
    units = [
        Unit(id="FRA_A_PIC", power="FRANCE", unit_type=UnitType.ARMY, province="PIC"),
        Unit(id="FRA_F_ENG", power="FRANCE", unit_type=UnitType.FLEET, province="ENG"),
        Unit(id="FRA_F_MAO", power="FRANCE", unit_type=UnitType.FLEET, province="MAO"),
    ]
    opts_idle = compute_unit_options(units, {}, "Movement")["FRA_A_PIC"]
    assert opts_idle.active_convoys == []
    # Both distant Spain and adjacent Belgium can be reached by convoy across ENG/MAO
    assert "SPA" in opts_idle.potential_convoys
    assert "BEL" in opts_idle.potential_convoys

    # Ordering F ENG C A PIC -> BEL promotes adjacent BEL to active_convoys (DATC 4.A.3 swap)
    orders_adj = {
        "FRA_F_ENG": Order(
            unit_id="FRA_F_ENG",
            power="FRANCE",
            unit_type=UnitType.FLEET,
            origin="ENG",
            order_type=OrderType.CONVOY,
            aux_unit_origin="PIC",
            target="BEL",
            is_explicit=True,
        )
    }
    opts_adj = compute_unit_options(units, orders_adj, "Movement")["FRA_A_PIC"]
    assert opts_adj.active_convoys == ["BEL"]
    assert "BEL" not in opts_adj.potential_convoys

    # Ordering both F ENG and F MAO promotes 2-fleet SPA to active_convoys
    orders_chain = {
        "FRA_F_ENG": Order(
            unit_id="FRA_F_ENG",
            power="FRANCE",
            unit_type=UnitType.FLEET,
            origin="ENG",
            order_type=OrderType.CONVOY,
            aux_unit_origin="PIC",
            target="SPA",
            is_explicit=True,
        ),
        "FRA_F_MAO": Order(
            unit_id="FRA_F_MAO",
            power="FRANCE",
            unit_type=UnitType.FLEET,
            origin="MAO",
            order_type=OrderType.CONVOY,
            aux_unit_origin="PIC",
            target="SPA",
            is_explicit=True,
        ),
    }
    opts_chain = compute_unit_options(units, orders_chain, "Movement")["FRA_A_PIC"]
    assert opts_chain.active_convoys == ["SPA"]


def test_fleet_convoy_options_exclude_dead_end_non_path_coasts_and_promote_ready_chains():
    """F MAO cannot carry A PIC to NWY or DEN, and promotes SPA once F ENG convoys."""
    units = [
        Unit(id="FRA_A_PIC", power="FRANCE", unit_type=UnitType.ARMY, province="PIC"),
        Unit(id="GER_A_HOL", power="GERMANY", unit_type=UnitType.ARMY, province="HOL"),
        Unit(id="FRA_F_ENG", power="FRANCE", unit_type=UnitType.FLEET, province="ENG"),
        Unit(id="FRA_F_MAO", power="FRANCE", unit_type=UnitType.FLEET, province="MAO"),
        Unit(id="ENG_F_NTH", power="ENGLAND", unit_type=UnitType.FLEET, province="NTH"),
    ]
    opts = compute_unit_options(units, {}, "Movement")

    # F MAO -> A PIC: every MAO shore, BRE among them as PIC, ENG, MAO, BRE is a route too, but
    # no shore that only ENG or NTH touches: the route would end before it came past MAO.
    mao_pic = opts["FRA_F_MAO"].convoy_targets["PIC"]
    assert mao_pic.direct == []
    assert {"SPA", "POR", "NAF", "GAS", "BRE"} <= set(mao_pic.chained)
    for dead_end in ("LON", "WAL", "BEL", "NWY", "DEN"):
        assert dead_end not in mao_pic.direct
        assert dead_end not in mao_pic.chained

    # F ENG -> A HOL: must exclude the shores that only NTH touches
    eng_hol = opts["FRA_F_ENG"].convoy_targets["HOL"]
    for nth_only in ("NWY", "DEN", "EDI", "YOR"):
        assert nth_only not in eng_hol.direct
        assert nth_only not in eng_hol.chained
    assert {"WAL", "BRE", "PIC", "LON"} <= set(eng_hol.chained)

    # Once F ENG is ordered CONVOY A PIC -> SPA, F MAO promotes SPA to direct (completes chain!)
    orders = {
        "FRA_F_ENG": Order(
            unit_id="FRA_F_ENG",
            power="FRANCE",
            unit_type=UnitType.FLEET,
            origin="ENG",
            order_type=OrderType.CONVOY,
            aux_unit_origin="PIC",
            target="SPA",
            is_explicit=True,
        )
    }
    opts_after = compute_unit_options(units, orders, "Movement")
    mao_pic_after = opts_after["FRA_F_MAO"].convoy_targets["PIC"]
    assert mao_pic_after.direct == ["SPA"]
    assert "SPA" not in mao_pic_after.chained


def test_convoy_reachability_never_leaks_foreign_orders_even_on_unmasked_sandbox_board():
    """Even with unmasked orders, foreign fleet convoys never turn destinations green and NTH keeps PIC chained."""
    units = [
        Unit(id="FRA_A_PIC", power="FRANCE", unit_type=UnitType.ARMY, province="PIC"),
        Unit(id="FRA_F_MAO", power="FRANCE", unit_type=UnitType.FLEET, province="MAO"),
        Unit(id="ENG_F_ENG", power="ENGLAND", unit_type=UnitType.FLEET, province="ENG"),
        Unit(id="ENG_F_NTH", power="ENGLAND", unit_type=UnitType.FLEET, province="NTH"),
    ]
    unmasked_orders = {
        "FRA_A_PIC": Order(
            unit_id="FRA_A_PIC",
            power="FRANCE",
            unit_type=UnitType.ARMY,
            origin="PIC",
            order_type=OrderType.MOVE,
            target="NWY",
            via_convoy=True,
            is_explicit=True,
        ),
        "ENG_F_ENG": Order(
            unit_id="ENG_F_ENG",
            power="ENGLAND",
            unit_type=UnitType.FLEET,
            origin="ENG",
            order_type=OrderType.CONVOY,
            aux_unit_origin="PIC",
            target="POR",
            is_explicit=True,
        ),
    }
    opts = compute_unit_options(units, unmasked_orders, "Movement")

    # 1. England's F NTH sees A PIC in `chained` (ocean blue), never promoted to `direct` (green) by A PIC's move
    assert "PIC" in opts["ENG_F_NTH"].convoyable_armies.chained
    assert "PIC" not in opts["ENG_F_NTH"].convoyable_armies.direct

    # 2. France's F MAO does NOT see POR as `direct` (green) because ENG_F_ENG belongs to England!
    assert opts["FRA_F_MAO"].convoy_targets["PIC"].direct == []
    assert "POR" in opts["FRA_F_MAO"].convoy_targets["PIC"].chained
    assert opts["FRA_A_PIC"].active_convoys == []
    assert "POR" in opts["FRA_A_PIC"].potential_convoys


def test_has_sea_path_through_matches_brute_force_simple_paths():
    """A fleet may convoy wherever it is on some route that crosses no sea twice, however long."""
    topo = get_topology(DEFAULT_MAP_ID)
    allowed = {"NTH", "ENG", "MAO", "IRI", "NAO", "HEL", "SKA", "WES"}
    coasts = sorted({c for s in allowed for c in topo.coasts_by_sea[s]})
    for via in sorted(allowed):
        for orig in coasts[:10]:
            for dest in coasts[:10]:
                assert has_sea_path_through(orig, dest, via, allowed, topo) == _brute_simple_path(
                    orig, dest, via, allowed
                ), f"Mismatch for {orig} -> {dest} via {via}"


def test_fleets_are_offered_every_convoy_route_not_only_the_shortest():
    """F NTH touches only LON, but NTH and ENG make a route from LON to BRE all the same."""
    fleets = [
        Unit(id="ENG_F_NTH", power="ENGLAND", unit_type=UnitType.FLEET, province="NTH"),
        Unit(id="ENG_F_ENG", power="ENGLAND", unit_type=UnitType.FLEET, province="ENG"),
    ]
    london = Unit(id="ENG_A_LON", power="ENGLAND", unit_type=UnitType.ARMY, province="LON")
    opts = compute_unit_options([london, *fleets], {}, "Movement")
    assert "BRE" in opts["ENG_F_NTH"].convoy_targets["LON"].chained
    assert "BRE" in opts["ENG_F_ENG"].convoy_targets["LON"].direct

    york = Unit(id="ENG_A_YOR", power="ENGLAND", unit_type=UnitType.ARMY, province="YOR")
    opts = compute_unit_options([york, *fleets], {}, "Movement")
    assert "BRE" in opts["ENG_F_NTH"].convoy_targets["YOR"].chained
    assert "BRE" in opts["ENG_F_ENG"].convoy_targets["YOR"].chained
    # The only way out of YOR is NTH, and the way back would cross it again.
    assert "NWY" in opts["ENG_F_NTH"].convoy_targets["YOR"].direct
    assert "NWY" not in opts["ENG_F_ENG"].convoy_targets["YOR"].chained


def test_valid_supports_include_convoyed_moves_and_split_coasts():
    units = [
        Unit(id="ENG_A_LON", power="ENGLAND", unit_type=UnitType.ARMY, province="LON"),
        Unit(id="ENG_F_ENG", power="ENGLAND", unit_type=UnitType.FLEET, province="ENG"),
        Unit(id="ENG_F_MAO", power="ENGLAND", unit_type=UnitType.FLEET, province="MAO"),
        Unit(id="FRA_F_WES", power="FRANCE", unit_type=UnitType.FLEET, province="WES"),
    ]
    opts = compute_unit_options(units, {}, "Movement")
    wes_sup = {s.unit_id: s for s in opts["FRA_F_WES"].valid_supports}
    # F WES borders SPA and NAF, which A LON can reach via ENG -> MAO convoy!
    assert "ENG_A_LON" in wes_sup
    assert {"NAF", "SPA"} <= set(wes_sup["ENG_A_LON"].moves)


def test_convoy_through_another_powers_fleets_is_not_an_own_fleet_convoy():
    """A route that needs a foreign fleet stays potential but is not one the player can arrange."""
    army = Unit(id="RUS_A_NWY", power="RUSSIA", unit_type=UnitType.ARMY, province="NWY")
    english_fleet = Unit(id="ENG_F_NTH", power="ENGLAND", unit_type=UnitType.FLEET, province="NTH")
    opts = compute_unit_options([army, english_fleet], {}, "Movement")["RUS_A_NWY"]
    assert "LON" in opts.potential_convoys
    assert opts.own_fleet_convoys == []

    own_fleet = Unit(id="RUS_F_NTH", power="RUSSIA", unit_type=UnitType.FLEET, province="NTH")
    opts = compute_unit_options([army, own_fleet], {}, "Movement")["RUS_A_NWY"]
    assert "LON" in opts.own_fleet_convoys
