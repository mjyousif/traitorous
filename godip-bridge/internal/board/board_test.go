package board_test

import (
	"maps"
	"slices"
	"testing"

	"github.com/zond/godip"
	"github.com/zond/godip/variants/classical/start"

	"github.com/mjyousif/traitorous/godip-bridge/internal/board"
	"github.com/mjyousif/traitorous/godip-bridge/internal/maptest"
)

// The 1901 map must play exactly like godip's own classical board.
func TestClassicalBoardMatchesGodip(t *testing.T) {
	ours, theirs := board.New(maptest.Load(t, maptest.Classical)), start.Graph()
	known := map[godip.Province]bool{}
	for _, node := range theirs.Provinces() {
		name := maptest.FromGodip(node)
		known[name] = true
		if !maps.Equal(ours.Flags(name), theirs.Flags(node)) {
			t.Errorf("%s is %v, in godip %v", name, ours.Flags(name), theirs.Flags(node))
		}
		for unitType, terrain := range map[godip.UnitType]godip.Flag{godip.Army: godip.Land, godip.Fleet: godip.Sea} {
			if !theirs.Flags(node)[terrain] {
				continue
			}
			want := []godip.Province{}
			for neighbor, edge := range theirs.Edges(node, false) {
				if edge[terrain] && theirs.Flags(neighbor)[terrain] {
					want = append(want, maptest.FromGodip(neighbor))
				}
			}
			slices.Sort(want)
			if got := ours.Neighbors(unitType, name); !slices.Equal(got, want) {
				t.Errorf("%s in %s can go to %v, in godip %v", unitType, name, got, want)
			}
		}
		owner, godipOwner := ours.SC(name), theirs.SC(node)
		if (owner == nil) != (godipOwner == nil) || owner != nil && !sameOwner(*owner, *godipOwner) {
			t.Errorf("%s is a center of %v, in godip of %v", name, owner, godipOwner)
		}
	}
	for _, node := range ours.Provinces() {
		if !known[node] && len(ours.Neighbors(godip.Army, node))+len(ours.Neighbors(godip.Fleet, node)) > 0 {
			t.Errorf("%s can be reached, but godip does not have it", node)
		}
	}
}

func sameOwner(ours, theirs godip.Nation) bool {
	return ours == theirs || string(ours) == map[godip.Nation]string{
		godip.Austria: "AUSTRIA", godip.England: "ENGLAND", godip.France: "FRANCE", godip.Germany: "GERMANY",
		godip.Italy: "ITALY", godip.Russia: "RUSSIA", godip.Turkey: "TURKEY",
	}[theirs]
}

func TestShippedMapsHaveNoProblems(t *testing.T) {
	for _, name := range maptest.Names(t) {
		if problems := board.New(maptest.Load(t, name)).Problems(); len(problems) > 0 {
			t.Errorf("%s: %v", name, problems)
		}
	}
}

// island is a small sound map: two coasts around a sea, one of them with named coasts.
func island() board.Spec {
	return board.Spec{
		Powers: []board.PowerSpec{{ID: "RED"}, {ID: "BLUE"}},
		Provinces: map[string]board.ProvinceSpec{
			"EST": {Type: board.Coast, IsSupplyCenter: true, HomePower: "RED", ArmyAdj: []string{"WST"},
				FleetAdj: map[string][]string{"": {"SEA", "WST/NC"}}},
			"WST": {Type: board.Coast, IsSupplyCenter: true, HomePower: "BLUE", Coasts: []string{"NC", "SC"},
				ArmyAdj: []string{"EST"}, FleetAdj: map[string][]string{"NC": {"EST", "SEA"}, "SC": {"SEA"}}},
			"SEA": {Type: board.Sea, FleetAdj: map[string][]string{"": {"EST", "WST/NC", "WST/SC"}}},
			"ROC": {Type: board.Impassable},
		},
		StartingUnits: []board.StartingUnitSpec{
			{Power: "RED", UnitType: board.Army, Province: "EST"},
			{Power: "BLUE", UnitType: board.Fleet, Province: "WST", Coast: "SC"},
		},
	}
}

func TestProblems(t *testing.T) {
	if problems := board.New(island()).Problems(); len(problems) > 0 {
		t.Fatalf("a sound map has problems: %v", problems)
	}
	for name, test := range map[string]struct {
		break_ func(*board.Spec)
		code   string
		at     string
	}{
		"neighbor that does not exist": {func(s *board.Spec) { armies(s, "EST", "WST", "XXX") }, "IMPOSSIBLE_NEIGHBOR", "EST"},
		"army neighbor at sea":         {func(s *board.Spec) { armies(s, "EST", "WST", "SEA") }, "IMPOSSIBLE_NEIGHBOR", "EST"},
		"impassable neighbor":          {func(s *board.Spec) { armies(s, "EST", "WST", "ROC") }, "IMPOSSIBLE_NEIGHBOR", "EST"},
		"fleet neighbor without its coast": {func(s *board.Spec) {
			s.Provinces["EST"].FleetAdj[""] = []string{"SEA", "WST"}
		}, "IMPOSSIBLE_NEIGHBOR", "EST"},
		"way that leads nowhere back": {func(s *board.Spec) { armies(s, "WST") }, "ONE_WAY_NEIGHBOR", "EST"},
		"fleet on no coast":           {func(s *board.Spec) { s.StartingUnits[1].Coast = "" }, "MISPLACED_UNIT", "WST"},
		"army at sea":                 {func(s *board.Spec) { s.StartingUnits[0].Province = "SEA" }, "MISPLACED_UNIT", "SEA"},
		"unit of no known type":       {func(s *board.Spec) { s.StartingUnits[0].UnitType = "X" }, "MISPLACED_UNIT", "EST"},
		"unit of no known power":      {func(s *board.Spec) { s.StartingUnits[0].Power = "GREEN" }, "UNKNOWN_UNIT_POWER", "EST"},
		"two units in one place": {func(s *board.Spec) {
			s.StartingUnits[0] = board.StartingUnitSpec{Power: "RED", UnitType: board.Army, Province: "WST"}
		}, "PROVINCE_TAKEN", "WST"},
	} {
		t.Run(name, func(t *testing.T) {
			spec := island()
			test.break_(&spec)
			problems := board.New(spec).Problems()
			if !slices.ContainsFunc(problems, func(p board.Problem) bool {
				return p.Code == test.code && p.Province == test.at && p.Message != ""
			}) {
				t.Errorf("no %s at %s in %v", test.code, test.at, problems)
			}
		})
	}
}

func armies(s *board.Spec, from string, to ...string) {
	province := s.Provinces[from]
	province.ArmyAdj = to
	s.Provinces[from] = province
}

func TestNeighborsMayBeInLowerCase(t *testing.T) {
	spec := island()
	armies(&spec, "EST", "wst")
	spec.Provinces["EST"].FleetAdj[""] = []string{"sea", "wst/nc"}
	if problems := board.New(spec).Problems(); len(problems) > 0 {
		t.Errorf("problems are %v", problems)
	}
}

func TestNationsWithoutAHomeCenterCount(t *testing.T) {
	spec := island()
	spec.Powers = append(spec.Powers, board.PowerSpec{ID: "GREEN"})
	if got := board.New(spec).Nations(); !slices.Equal(got, []godip.Nation{"BLUE", "GREEN", "RED"}) {
		t.Errorf("nations are %v", got)
	}
}
