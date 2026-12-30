package turn

import (
	"github.com/zond/godip"

	"github.com/mjyousif/traitorous/godip-bridge/internal/board"
)

// Options is what a board leaves its powers to settle, before anyone gives an order.
type Options struct {
	// Adjustments is what each power owes in winter.
	Adjustments map[string]Adjustment `json:"adjustments"`
	// Retreats lists the empty neighbors each dislodged unit could go to, by unit ID.
	Retreats map[string][]string `json:"retreats"`
}

// OptionsFor works out what a winter or a retreat phase on this board has to settle.
func OptionsFor(b *board.Board, r Request) (*Options, error) {
	units, _ := onePerPlace(r.Units)
	s, err := newState(b, newPhase(godip.Fall, godip.Adjustment), units, r.SupplyCenters)
	if err != nil {
		return nil, err
	}
	return &Options{adjustments(b, s), openRetreats(b, units)}, nil
}

// Rehearse plays a spring in which every starting unit holds, to find out whether godip takes a
// map that has no other problems.
func Rehearse(b *board.Board) error {
	units := []Unit{}
	for _, unit := range b.StartingUnits() {
		units = append(units, Unit{
			ID: unit.Province, Power: unit.Power, Type: unit.UnitType, Province: unit.Province, Coast: unit.Coast,
		})
	}
	_, err := Play(b, Request{Phase: Phase{Spring, 1, Movement}, Units: units})
	return err
}
