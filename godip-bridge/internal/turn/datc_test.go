package turn

import (
	"cmp"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/zond/godip"
	"github.com/zond/godip/datc"
	"github.com/zond/godip/variants/classical"

	"github.com/mjyousif/traitorous/godip-bridge/internal/board"
	"github.com/mjyousif/traitorous/godip-bridge/internal/maptest"
)

// The cases this app cannot express, and why.
var inexpressible = map[string]string{
	"6.A.5": "a support into the supported unit's own province is how this app writes a support to hold",
	"6.B.9": "a support names no coast in this app, so it cannot name the wrong one",
}

// TestDATC plays the Diplomacy Adjudicator Test Cases that come with godip on this app's own map.
func TestDATC(t *testing.T) {
	dir, err := exec.Command("go", "list", "-m", "-f", "{{.Dir}}", "github.com/zond/godip").Output()
	if err != nil {
		t.Fatal(err)
	}
	files, _ := filepath.Glob(filepath.Join(strings.TrimSpace(string(dir)), "variants/classical/datc/*.txt"))
	if len(files) == 0 {
		t.Fatal("godip has no test cases")
	}
	b := board.New(maptest.Load(t, maptest.Classical))
	parser := datc.Parser{
		Variant:        "Standard",
		OrderParser:    classical.DATCOrder,
		PhaseParser:    classical.DATCPhase,
		NationParser:   classical.DATCNation,
		UnitTypeParser: classical.DATCUnitType,
		ProvinceParser: classical.DATCProvince,
	}
	for _, name := range files {
		file, err := os.Open(name)
		if err != nil {
			t.Fatal(err)
		}
		defer file.Close()
		err = parser.Parse(file, func(states *datc.StatePair) {
			t.Run(states.Case, func(t *testing.T) {
				number, _, _ := strings.Cut(states.Case, " ")
				if why, ok := inexpressible[number]; ok {
					t.Skip(why)
				}
				playCase(t, b, states)
			})
		})
		if err != nil {
			t.Fatal(err)
		}
	}
}

// Set behind the province in the ID of a dislodged unit, since its attacker stands there too.
const dislodgedMark = " dislodged"

func playCase(t *testing.T, b *board.Board, states *datc.StatePair) {
	before := states.Before
	r := Request{
		SupplyCenters: map[string]string{},
		Retreats:      map[string][]string{},
		Phase:         Phase{Season: Spring, Year: 1901, Type: Movement},
	}
	if before.Phase != nil {
		r.Phase.Season = string(before.Phase.Season())
		r.Phase.Type = map[godip.PhaseType]string{
			godip.Movement: Movement, godip.Retreat: Retreats, godip.Adjustment: Adjustments,
		}[before.Phase.Type()]
	}
	for center, owner := range before.SCs {
		r.SupplyCenters[string(maptest.FromGodip(center))] = power(owner)
	}
	for node, unit := range before.Units {
		r.Units = append(r.Units, caseUnit(node, unit, false))
	}
	for node, unit := range before.Dislodgeds {
		r.Units = append(r.Units, caseUnit(node, unit, true))
	}
	given := []datc.NationalizedOrder{}
	for _, order := range before.Orders {
		given = append(given, order)
	}
	slices.SortFunc(given, func(one, other datc.NationalizedOrder) int { return one.Order.At().Compare(other.Order.At()) })
	for _, order := range given {
		r.Orders = append(r.Orders, caseOrder(r, order))
	}
	for unit, open := range openRetreats(b, r.Units) {
		r.Retreats[unit] = slices.DeleteFunc(open, func(to string) bool { return closed(before, unit, to) })
	}
	result, err := Play(b, r)
	if err != nil {
		t.Fatal(err)
	}
	got, want := []string{}, []string{}
	for _, outcome := range result.Units {
		i := slices.IndexFunc(r.Units, func(u Unit) bool { return u.ID == outcome.UnitID })
		if !outcome.Destroyed {
			got = append(got, describe(r.Units[i], outcome.Province, outcome.Coast, outcome.Dislodged))
		}
	}
	if r.Phase.Type == Retreats {
		for _, unit := range r.Units {
			if !unit.Dislodged {
				got = append(got, describe(unit, unit.Province, unit.Coast, false))
			}
		}
	}
	for _, unit := range result.Built {
		got = append(got, describe(unit, unit.Province, unit.Coast, false))
	}
	for node, unit := range states.After.Units {
		u := caseUnit(node, unit, false)
		want = append(want, describe(u, u.Province, u.Coast, false))
	}
	for node, unit := range states.After.Dislodgeds {
		u := caseUnit(node, unit, false)
		want = append(want, describe(u, u.Province, u.Coast, true))
	}
	slices.Sort(got)
	slices.Sort(want)
	if !slices.Equal(got, want) {
		t.Errorf("got  %v\nwant %v", got, want)
	}
}

// power is this app's ID for a nation of godip's.
func power(nation godip.Nation) string { return strings.ToUpper(string(nation)) }

func describe(unit Unit, province, coast string, dislodged bool) string {
	return strings.TrimSpace(fmt.Sprintf("%s %s %s %s%s", unit.Power, unit.Type, province, coast,
		map[bool]string{true: dislodgedMark}[dislodged]))
}

func caseUnit(node godip.Province, unit godip.Unit, dislodged bool) Unit {
	province, coast := board.Name(maptest.FromGodip(node))
	letter := map[godip.UnitType]string{godip.Army: board.Army, godip.Fleet: board.Fleet}[unit.Type]
	id := province
	if dislodged {
		id += dislodgedMark
	}
	return Unit{ID: id, Power: power(unit.Nation), Type: letter, Province: province, Coast: coast, Dislodged: dislodged}
}

// caseOrder translates an order into the app's form.
func caseOrder(r Request, given datc.NationalizedOrder) Order {
	names := []godip.Province{}
	for _, target := range given.Order.Targets() {
		names = append(names, maptest.FromGodip(target))
	}
	origin, coast := board.Name(names[0])
	order := Order{Power: power(given.Nation), Origin: origin, Coast: coast}
	for _, unit := range r.Units {
		// Only units that take part in the phase have orders.
		if unit.Province == origin && unit.Power == order.Power && unit.Dislodged == (r.Phase.Type == Retreats) {
			order.UnitID, order.UnitType = unit.ID, unit.Type
		}
	}
	switch given.Order.Type() {
	case godip.Hold:
		order.Type = Hold
	case godip.Move:
		order.Type = Move
		if r.Phase.Type == Retreats {
			order.Type = Retreat
		}
		order.Target, order.Coast = board.Name(names[1])
		order.ViaConvoy = given.Order.Flags()[godip.ViaConvoy]
	case godip.Support, godip.Convoy:
		order.Type = map[godip.OrderType]string{godip.Support: Support, godip.Convoy: Convoy}[given.Order.Type()]
		order.Of, order.Target = string(names[1].Super()), string(names[len(names)-1].Super())
	case godip.Disband:
		order.Type = Disband
	case godip.Build:
		order.Type = Build
		order.UnitType = map[bool]string{true: board.Army, false: board.Fleet}[strings.HasSuffix(fmt.Sprint(given.Order), "Army")]
	}
	order.UnitType = cmp.Or(order.UnitType, board.Army)
	return order
}

// closed says whether the movement before a retreat phase rules out retreating to a place: the
// attacker came from there other than by convoy, or a standoff left it empty. A unit pushed back
// by one from the place it was going to had no part in a standoff there.
func closed(before *datc.State, unit, to string) bool {
	from, to := strings.TrimSuffix(unit, dislodgedMark), string(godip.Province(to).Super())
	succeeded := moves(before.SuccessfulOrders)
	if convoyed, moved := succeeded[[2]string{to, from}]; moved && !convoyed {
		return true
	}
	for failed := range moves(before.FailedOrders) {
		if _, pushedBack := succeeded[[2]string{to, failed[0]}]; failed[1] == to && !pushedBack {
			return true
		}
	}
	return false
}

// moves gives, for every move by where it started and was going to, whether it was by convoy.
func moves(given map[godip.Province]datc.NationalizedOrder) map[[2]string]bool {
	result := map[[2]string]bool{}
	for _, one := range given {
		if targets := one.Order.Targets(); one.Order.Type() == godip.Move {
			from, to := maptest.FromGodip(targets[0]).Super(), maptest.FromGodip(targets[1]).Super()
			result[[2]string{string(from), string(to)}] = one.Order.Flags()[godip.ViaConvoy]
		}
	}
	return result
}
