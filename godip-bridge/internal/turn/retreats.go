package turn

import (
	"slices"

	"github.com/zond/godip"
	"github.com/zond/godip/orders"

	"github.com/mjyousif/traitorous/godip-bridge/internal/board"
)

// playRetreats moves dislodged units to where they were ordered to retreat. A unit that was not
// ordered to, cannot go there, or meets another retreating unit there is destroyed.
func playRetreats(b *board.Board, r Request) (*Result, error) {
	season, err := r.Phase.season()
	if err != nil {
		return nil, err
	}
	s, err := newState(b, newPhase(season, godip.Retreat), r.Units, r.SupplyCenters)
	if err != nil {
		return nil, err
	}
	byUnit := r.ordersByUnit()
	open := openRetreats(b, r.Units)
	illegal := map[string]error{}
	for _, unit := range r.Units {
		order := byUnit[unit.ID]
		if !unit.Dislodged || order.Type != Retreat {
			continue
		}
		allowed, listed := r.Retreats[unit.ID]
		if !listed {
			allowed = open[unit.ID]
		}
		retreat := orders.Move(nodeOf(b, unit), b.Node(order.UnitType, order.Target, order.Coast))
		if order.UnitType != unit.Type || order.Origin != unit.Province ||
			!slices.Contains(allowed, string(retreat.Targets()[1])) {
			illegal[unit.ID] = godip.ErrIllegalRetreat
			continue
		}
		if _, err := retreat.Validate(s); err != nil {
			illegal[unit.ID] = err
			continue
		}
		if err := s.SetOrder(nodeOf(b, unit), retreat); err != nil {
			return nil, err
		}
	}
	given := s.Orders()
	if err := s.Next(); err != nil {
		return nil, err
	}
	units := []Outcome{}
	for _, unit := range r.Units {
		if !unit.Dislodged {
			continue
		}
		node := nodeOf(b, unit)
		outcome := Outcome{UnitID: unit.ID, Legal: true, Destroyed: true, Province: unit.Province, Coast: unit.Coast}
		if err, bad := illegal[unit.ID]; bad {
			outcome.Legal, outcome.Error = false, errorName(err)
		} else if order, ok := given[node]; ok {
			outcome.Error = errorName(s.Resolutions()[node])
			if outcome.Error == "" {
				outcome.Destroyed = false
				outcome.Province, outcome.Coast = board.Name(order.Targets()[1])
			}
		}
		units = append(units, outcome)
	}
	return advance(b, r, s, units), nil
}

// openRetreats lists the empty neighbors each dislodged unit could retreat to, by unit ID, for a
// board that came without the phase that dislodged them. Which places a standoff or the attacker
// rules out is no longer known then.
func openRetreats(b *board.Board, units []Unit) map[string][]string {
	taken := map[godip.Province]bool{}
	for _, unit := range units {
		if !unit.Dislodged {
			taken[godip.Province(unit.Province)] = true
		}
	}
	open := map[string][]string{}
	for _, unit := range units {
		if !unit.Dislodged {
			continue
		}
		open[unit.ID] = []string{}
		unitType, _ := board.UnitType(unit.Type)
		for _, to := range b.Neighbors(unitType, nodeOf(b, unit)) {
			if !taken[to.Super()] {
				open[unit.ID] = append(open[unit.ID], string(to))
			}
		}
	}
	return open
}
