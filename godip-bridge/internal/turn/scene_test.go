package turn

import (
	"strings"
	"testing"

	"github.com/zond/godip"

	"github.com/mjyousif/traitorous/godip-bridge/internal/board"
	"github.com/mjyousif/traitorous/godip-bridge/internal/maptest"
)

// A line is a unit with its order, such as "ENGLAND A YOR - NWY VIA", "FRANCE F BRE S PIC - ENG",
// "ITALY F ION C TUN - GRE" or "TURKEY A CON", and what should become of it (see tell).
type line struct{ order, want string }

func lines(pairs ...string) []line {
	result := []line{}
	for i := 0; i < len(pairs); i += 2 {
		result = append(result, line{pairs[i], pairs[i+1]})
	}
	return result
}

// scene is a movement phase with these units and orders. A unit's ID is its province.
func scene(scene []line) Request {
	r := Request{Phase: Phase{Spring, 1901, Movement}, SupplyCenters: map[string]string{}}
	for _, line := range scene {
		words := strings.Fields(line.order)
		unit := Unit{Power: words[0], Type: words[1]}
		unit.Province, unit.Coast = board.Name(godip.Province(words[2]))
		unit.ID = unit.Province
		order := Order{UnitID: unit.ID, Power: unit.Power, UnitType: unit.Type, Origin: unit.Province, Type: Hold}
		if words = words[3:]; len(words) > 0 {
			order.Type = map[string]string{"-": Move, "S": Support, "C": Convoy}[words[0]]
			order.Target, order.Coast = board.Name(godip.Province(words[1]))
			if order.Type != Move {
				order.Of, order.Target = words[1], words[len(words)-1]
			}
			order.ViaConvoy = words[len(words)-1] == "VIA"
		}
		r.Units, r.Orders = append(r.Units, unit), append(r.Orders, order)
	}
	return r
}

// check plays a scene on the 1901 map and compares what became of every unit.
func check(t *testing.T, scene_ []line) *Result {
	t.Helper()
	result, err := Play(board.New(maptest.Load(t, maptest.Classical)), scene(scene_))
	if err != nil {
		t.Fatal(err)
	}
	for i, outcome := range result.Units {
		if got := tell(outcome); got != scene_[i].want {
			t.Errorf("%s\n got  %s\n want %s", scene_[i].order, got, scene_[i].want)
		}
	}
	return result
}

// tell says where a unit stands after the phase, followed by what went wrong: "BEL", "HOL
// ErrBounce", "PIC void ErrInvalidSupporteeOrder", "ENG dislodged by IRI to MAO PIC".
func tell(o Outcome) string {
	words := []string{string(godip.Province(o.Province).Join(godip.Province(o.Coast)))}
	if !o.Legal {
		words = append(words, "illegal")
	}
	if o.Void {
		words = append(words, "void")
	}
	if o.Error != "" {
		words = append(words, o.Error)
	}
	if o.Dislodged {
		words = append(words, "dislodged by "+o.DislodgedBy)
	}
	if len(o.Retreats) > 0 {
		words = append(words, "to", strings.Join(o.Retreats, " "))
	}
	if o.Destroyed {
		words = append(words, "destroyed")
	}
	return strings.Join(words, " ")
}
