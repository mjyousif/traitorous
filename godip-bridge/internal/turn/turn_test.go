package turn

import (
	"testing"

	"github.com/mjyousif/traitorous/godip-bridge/internal/board"
	"github.com/mjyousif/traitorous/godip-bridge/internal/maptest"
)

func TestOnlyTheFirstOfTwoUnitsInOnePlaceStays(t *testing.T) {
	b := board.New(maptest.Load(t, maptest.Classical))
	extra := Unit{ID: "extra", Power: "FRANCE", Type: board.Army, Province: "SPA"}
	r := Request{
		Units:         append(standing("FRANCE", "F SPA/SC", "A PAR"), extra),
		SupplyCenters: centers("FRANCE", "SPA", "PAR"),
	}
	for _, phase := range []Phase{{Spring, 1905, Movement}, {Spring, 1905, Retreats}, {Winter, 1905, Adjustments}} {
		r.Phase = phase
		result, err := Play(b, r)
		if err != nil {
			t.Fatalf("%v: %v", phase, err)
		}
		lost := []string{}
		for _, outcome := range result.Units {
			if outcome.Destroyed {
				lost = append(lost, outcome.UnitID)
			}
		}
		if len(lost) != 1 || lost[0] != "extra" {
			t.Errorf("%v destroyed %v", phase, lost)
		}
	}
	options, err := OptionsFor(b, r)
	if err != nil {
		t.Fatal(err)
	}
	if owed := options.Adjustments["FRANCE"].Count; owed != 0 {
		t.Errorf("France owes %d, want 0", owed)
	}
}
