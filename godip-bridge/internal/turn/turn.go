// Package turn plays one phase of a game with godip and reports what became of every unit.
package turn

import (
	"fmt"

	"github.com/zond/godip"
	"github.com/zond/godip/orders"
	"github.com/zond/godip/phase"
	"github.com/zond/godip/state"

	"github.com/mjyousif/traitorous/godip-bridge/internal/board"
)

// Phases and seasons, as the app spells them.
const (
	Movement    = "Movement"
	Retreats    = "Retreats"
	Adjustments = "Adjustments"

	Spring = "Spring"
	Fall   = "Fall"
	Winter = "Winter"
)

// Order types, as the app spells them.
const (
	Hold    = "HOLD"
	Move    = "MOVE"
	Support = "SUPPORT"
	Convoy  = "CONVOY"
	Retreat = "RETREAT"
	Disband = "DISBAND"
	Build   = "BUILD"
)

// Phase is a point in the game's calendar.
type Phase struct {
	Season string `json:"season"`
	Year   int    `json:"year"`
	Type   string `json:"type"`
}

// Unit is a unit on the board.
type Unit struct {
	ID        string `json:"id,omitempty"`
	Power     string `json:"power"`
	Type      string `json:"type"`
	Province  string `json:"province"`
	Coast     string `json:"coast,omitempty"`
	Dislodged bool   `json:"dislodged,omitempty"`
}

// Order is an order for one unit, or a build in a home center (which has no unit yet).
//
// A support or convoy names the other unit by the province it stands in (Of) and where that unit
// is going (Target). A support to hold has the same province in both.
type Order struct {
	UnitID    string `json:"unitId"`
	Power     string `json:"power"`
	Type      string `json:"type"`
	UnitType  string `json:"unitType"`
	Origin    string `json:"origin"`
	Of        string `json:"of"`
	Target    string `json:"target"`
	Coast     string `json:"coast"`
	ViaConvoy bool   `json:"viaConvoy"`
}

// Request is the board at the start of a phase, and the orders given.
type Request struct {
	Phase          Phase             `json:"phase"`
	Units          []Unit            `json:"units"`
	Orders         []Order           `json:"orders"`
	SupplyCenters  map[string]string `json:"supplyCenters"`
	VictoryCenters int               `json:"victoryCenters"`
	// Retreats lists where each dislodged unit may go, by unit ID, as the movement phase that
	// dislodged it reported them. For a unit it leaves out, any empty neighbor will do.
	Retreats map[string][]string `json:"retreats"`
}

// Result is the board after the phase.
type Result struct {
	// Units has an outcome for every unit that had a part in the phase.
	Units []Outcome `json:"units"`
	// Built has the units that were not on the board before.
	Built         []Unit            `json:"built,omitempty"`
	SupplyCenters map[string]string `json:"supplyCenters"`
	Next          Phase             `json:"next"`
	// Adjustments says what each power owes, when Next is a winter.
	Adjustments map[string]Adjustment `json:"adjustments,omitempty"`
	Winner      string                `json:"winner,omitempty"`
}

// Play resolves one phase.
func Play(b *board.Board, r Request) (*Result, error) {
	units, extra := onePerPlace(r.Units)
	r.Units = units
	result, err := playPhase(b, r)
	if err != nil {
		return nil, err
	}
	for _, unit := range extra {
		result.Units = append(result.Units, Outcome{
			UnitID: unit.ID, Destroyed: true, Province: unit.Province, Coast: unit.Coast,
		})
	}
	return result, nil
}

func playPhase(b *board.Board, r Request) (*Result, error) {
	switch r.Phase.Type {
	case Movement:
		return playMovement(b, r)
	case Retreats:
		return playRetreats(b, r)
	case Adjustments:
		return playAdjustments(b, r)
	}
	return nil, fmt.Errorf("unknown phase %q", r.Phase.Type)
}

// onePerPlace takes out every unit that stands where another already does. The engine before this
// one could let a unit retreat onto another, so a stored game may still have two in one place.
func onePerPlace(units []Unit) (kept, extra []Unit) {
	type place struct {
		province  string
		dislodged bool
	}
	taken := map[place]bool{}
	for _, unit := range units {
		at := place{unit.Province, unit.Dislodged}
		if taken[at] {
			extra = append(extra, unit)
			continue
		}
		taken[at] = true
		kept = append(kept, unit)
	}
	return kept, extra
}

func (r Request) ordersByUnit() map[string]Order {
	byUnit := map[string]Order{}
	for _, order := range r.Orders {
		if order.UnitID != "" {
			byUnit[order.UnitID] = order
		}
	}
	return byUnit
}

// newState puts units and supply centers on the board at the start of a phase.
func newState(
	b *board.Board, phase godip.Phase, units []Unit, centers map[string]string,
) (*state.State, error) {
	standing := map[godip.Province]godip.Unit{}
	dislodged := map[godip.Province]godip.Unit{}
	for _, unit := range units {
		unitType, err := board.UnitType(unit.Type)
		if err != nil {
			return nil, err
		}
		place := standing
		if unit.Dislodged {
			place = dislodged
		}
		place[nodeOf(b, unit)] = godip.Unit{Type: unitType, Nation: godip.Nation(unit.Power)}
	}
	s := state.New(b, phase, breakCycle, nil, nil)
	if err := s.SetUnits(standing); err != nil {
		return nil, err
	}
	if err := s.SetDislodgeds(dislodged); err != nil {
		return nil, err
	}
	owners := map[godip.Province]godip.Nation{}
	for province, power := range centers {
		owners[godip.Province(province)] = godip.Nation(power)
	}
	return s.SetSupplyCenters(owners), nil
}

func nodeOf(b *board.Board, unit Unit) godip.Province {
	return b.Node(unit.Type, unit.Province, unit.Coast)
}

// newPhase is a classical phase. The year is left out: the app's calendar is not godip's, whose
// winter is the end of the fall.
func newPhase(season godip.Season, kind godip.PhaseType) godip.Phase {
	return phase.Generator(orders.NewParser(nil), capturesCenters)(0, season, kind)
}

// capturesCenters says when supply centers change hands: once the fall's retreats are over.
func capturesCenters(p *phase.Phase) bool {
	return p.Ty == godip.Retreat && p.Se == godip.Fall
}
