package turn

import (
	"encoding/json"
	"testing"

	"github.com/zond/godip"

	"github.com/mjyousif/traitorous/godip-bridge/internal/board"
	"github.com/mjyousif/traitorous/godip-bridge/internal/maptest"
)

func TestMovement(t *testing.T) {
	for name, scene := range map[string][]line{
		"a fleet that adds nothing may still convoy": lines(
			"ENGLAND A YOR - BEL", "BEL",
			"ENGLAND F NTH C YOR - BEL", "NTH",
			"ENGLAND F ENG C YOR - BEL", "ENG",
		),
		"a convoy may go the long way round": lines(
			"ENGLAND A YOR - NWY", "NWY",
			"ENGLAND F NTH C YOR - NWY", "NTH",
			"ENGLAND F ENG C YOR - NWY", "ENG",
			"ENGLAND F IRI C YOR - NWY", "IRI",
			"ENGLAND F NAO C YOR - NWY", "NAO",
			"ENGLAND F NWG C YOR - NWY", "NWG",
		),
		"a fleet on no route cannot convoy": lines(
			"ENGLAND A YOR - NWY", "NWY",
			"ENGLAND F NTH C YOR - NWY", "NTH",
			"ENGLAND F ENG C YOR - NWY", "ENG illegal ErrIllegalConvoyPath",
		),
		"an army crosses the border when its convoy falls through": lines(
			"GERMANY A HOL - BEL", "BEL",
			"GERMANY F NTH C HOL - BEL", "NTH ErrConvoyDislodged dislodged by ENG to DEN EDI HEL HOL NWG NWY SKA YOR",
			"FRANCE F ENG - NTH", "NTH",
			"FRANCE F LON S ENG - NTH", "LON",
		),
		"an army ordered via convoy stays when its convoy falls through": lines(
			"GERMANY A HOL - BEL VIA", "HOL ErrMissingConvoyPath",
			"GERMANY F NTH C HOL - BEL", "NTH ErrConvoyDislodged dislodged by ENG to BEL DEN EDI HEL NWG NWY SKA YOR",
			"FRANCE F ENG - NTH", "NTH",
			"FRANCE F LON S ENG - NTH", "LON",
		),
		"an army ordered via convoy crosses the border when nobody convoys it": lines(
			"GERMANY A HOL - BEL VIA", "BEL",
			"GERMANY F NTH", "NTH",
		),
		"an army ordered via convoy crosses the border when only part of a convoy is ordered": lines(
			"RUSSIA A NWY - STP VIA", "STP",
			"RUSSIA F NWG C NWY - STP", "NWG void ErrMissingConvoyee",
			"RUSSIA F BAR", "BAR",
		),
		"an army that would save its own convoy by land stays": lines(
			"GERMANY A HOL - BEL", "HOL ErrMissingConvoyPath",
			"GERMANY F NTH C HOL - BEL", "NTH ErrConvoyDislodged dislodged by ENG to DEN EDI HEL LON NWG NWY SKA YOR",
			"FRANCE F BEL S ENG - NTH", "BEL",
			"FRANCE F ENG - NTH", "NTH",
		),
		"a convoy around the fleet under attack cuts the support for that attack": lines(
			"RUSSIA A SWE - DEN VIA", "SWE ErrBounce",
			"RUSSIA F SKA C SWE - DEN", "SKA",
			"RUSSIA F BAL C SWE - DEN", "BAL",
			"GERMANY F DEN S NTH - SKA", "DEN ErrSupportBroken",
			"GERMANY F NTH - SKA", "NTH ErrBounce",
		),
		"support by the attacker's country counts in a head-to-head battle": lines(
			"ENGLAND A PIC - BUR", "PIC ErrBounce",
			"ENGLAND A PAR S PIC - BUR", "PAR",
			"ENGLAND A BEL S BUR - PIC", "BEL",
			"FRANCE A BUR - PIC", "BUR ErrBounce",
		),
		"support for something else": lines(
			"FRANCE A PIC S BUR - PAR", "PIC void ErrInvalidSupporteeOrder",
			"FRANCE A GAS S BUR", "GAS void ErrInvalidSupporteeOrder",
			"FRANCE A BUR - RUH", "RUH",
			"FRANCE A MAR S BRE - GAS", "MAR void ErrInvalidSupporteeOrder",
			"FRANCE F BRE", "BRE",
		),
		"support against a unit of one's own country": lines(
			"FRANCE A PAR", "PAR",
			"FRANCE A PIC S BUR - PAR", "PIC void",
			"GERMANY A BUR - PAR", "BUR ErrBounce",
		),
		"a convoy for an army that goes elsewhere": lines(
			"ENGLAND A YOR - LON", "LON",
			"ENGLAND F NTH C YOR - NWY", "NTH void ErrMissingConvoyee",
		),
		"every fleet of a broken chain fails": lines(
			"ENGLAND A LON - SPA", "LON ErrMissingConvoyPath",
			"ENGLAND F ENG C LON - SPA", "ENG ErrConvoyDislodged",
			"ENGLAND F MAO C LON - SPA", "MAO ErrConvoyDislodged dislodged by WES to BRE GAS IRI NAF NAO SPA/NC SPA/SC",
			"FRANCE F WES - MAO", "MAO",
			"FRANCE F POR S WES - MAO", "POR",
		),
		"orders a unit cannot carry out": lines(
			"FRANCE A PAR - MUN", "PAR illegal ErrMissingConvoyPath",
			"FRANCE A GAS - ENG", "GAS illegal ErrIllegalDestination",
			"FRANCE F BRE - PAR", "BRE illegal ErrIllegalDestination",
			"FRANCE F MAO - SPA", "MAO illegal ErrIllegalDestination",
			"FRANCE A MAR S PAR - PIC", "MAR illegal ErrIllegalSupportDestination",
			"FRANCE A BUR S BRE - PAR", "BUR illegal ErrIllegalSupportMove",
			"FRANCE F ENG C PIC - MUN", "ENG illegal ErrIllegalConvoyPath",
			"FRANCE A PIC - NTH", "PIC illegal ErrIllegalDestination",
			"FRANCE F NTH C PIC - ENG", "NTH illegal ErrIllegalConvoyPath",
			"FRANCE A POR - MAR VIA", "POR illegal ErrMissingConvoyPath",
		),
		"a fleet cannot support the army only it could carry": lines(
			"ITALY A TUN - NAP", "TUN ErrMissingConvoyPath",
			"ITALY F TYS S TUN - NAP", "TYS illegal ErrIllegalSupportMove",
		),
	} {
		t.Run(name, func(t *testing.T) { check(t, scene) })
	}
}

// A fleet may convoy wherever it is on some route that crosses no sea twice, however long. This
// compares every convoy on the 1901 map, with a fleet in every sea, with a plain search of all
// such routes.
func TestConvoysMayTakeAnyRoute(t *testing.T) {
	b := board.New(maptest.Load(t, maptest.Classical))
	seas, shores, units := map[godip.Province]bool{}, []godip.Province{}, []Unit{}
	for _, node := range b.Provinces() {
		flags := b.AllFlags(node)
		switch {
		case node.Super() != node:
		case flags[godip.Sea] && flags[godip.Land]:
			shores = append(shores, node)
		case flags[godip.Sea]:
			seas[node] = true
			units = append(units, Unit{ID: string(node), Power: "ENGLAND", Type: board.Fleet, Province: string(node)})
		}
	}
	type convoy struct{ sea, from, to godip.Province }
	possible := map[convoy]bool{}
	for _, from := range shores {
		var search func(route []godip.Province)
		search = func(route []godip.Province) {
			for next := range b.Edges(route[len(route)-1], false) {
				next = next.Super()
				if b.AllFlags(next)[godip.Land] && next != from {
					for _, sea := range route {
						possible[convoy{sea, from, next}] = true
					}
				}
				if seas[next] && !contains(route, next) {
					search(append(route[:len(route):len(route)], next))
				}
			}
		}
		for sea := range seas {
			if touches(b, sea, from) {
				search([]godip.Province{sea})
			}
		}
	}
	longest := 0
	for _, from := range shores {
		army := Unit{ID: "army", Power: "ENGLAND", Type: board.Army, Province: string(from)}
		s, err := newState(b, newPhase(godip.Spring, godip.Movement), append(units, army), nil)
		if err != nil {
			t.Fatal(err)
		}
		ways := newSeaway(s)
		for _, to := range shores {
			convoys := 0
			for _, fleet := range units {
				order := Order{Type: Convoy, UnitType: board.Fleet, Origin: fleet.Province, Of: string(from), Target: string(to)}
				_, err := movementOrder(b, s, ways, fleet, order)
				if want := possible[convoy{godip.Province(fleet.Province), from, to}]; (err == nil) != want {
					t.Errorf("%s C %s - %s: possible is %v, but the order gives %v", fleet.Province, from, to, want, err)
				}
				if err == nil {
					convoys++
				}
			}
			longest = max(longest, convoys)
		}
	}
	if longest < 10 {
		t.Errorf("no convoy could use more than %d fleets, so this shows little about long ones", longest)
	}
}

func touches(b *board.Board, sea, shore godip.Province) bool {
	for next := range b.Edges(sea, false) {
		if next.Super() == shore {
			return true
		}
	}
	return false
}

func contains(route []godip.Province, sea godip.Province) bool {
	for _, crossed := range route {
		if crossed == sea {
			return true
		}
	}
	return false
}

// History is played again from its orders, so a phase must always come out the same.
func TestOutcomesAreRepeatable(t *testing.T) {
	b := board.New(maptest.Load(t, maptest.Classical))
	tangle := scene(lines(
		"ENGLAND A LON - BEL", "", "ENGLAND F ENG C LON - BEL", "", "ENGLAND F NTH C LON - BEL", "",
		"FRANCE F BEL S BRE - ENG", "", "FRANCE F BRE - ENG", "", "FRANCE A PIC - BEL", "",
		"GERMANY A HOL - BEL", "", "GERMANY A RUH S HOL - BEL", "", "GERMANY F DEN - NTH", "", "GERMANY F HEL S DEN - NTH", "",
		"RUSSIA F NWY - NTH", "", "RUSSIA F SKA S NWY - NTH", "",
	))
	var first string
	for i := range 300 {
		result, err := Play(b, tangle)
		if err != nil {
			t.Fatal(err)
		}
		text, _ := json.Marshal(result)
		if first == "" {
			first = string(text)
		}
		if string(text) != first {
			t.Fatalf("run %d differs:\n%s\n%s", i, first, text)
		}
	}
}
