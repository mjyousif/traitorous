package turn

import (
	"slices"
	"time"

	"github.com/zond/godip"
	"github.com/zond/godip/orders"

	"github.com/mjyousif/traitorous/godip-bridge/internal/board"
)

// Adjustment is what a power owes in winter.
type Adjustment struct {
	// Count is how many units it may build, or, below zero, must disband.
	Count int `json:"count"`
	// Homes are the empty home centers it holds, where it may build.
	Homes []string `json:"homes"`
}

// adjustments compares every power's centers with its units. A power never may build more units
// than it has places for.
func adjustments(b *board.Board, v godip.Validator) map[string]Adjustment {
	result := map[string]Adjustment{}
	for _, power := range b.Nations() {
		owed := 0
		for _, owner := range v.SupplyCenters() {
			if owner == power {
				owed++
			}
		}
		for _, unit := range v.Units() {
			if unit.Nation == power {
				owed--
			}
		}
		homes := []string{}
		if owed > 0 {
			for _, home := range b.SCs(power) {
				_, _, taken := v.Unit(home)
				if owner, _, _ := v.SupplyCenter(home); owner == power && !taken {
					homes = append(homes, string(home))
				}
			}
			slices.Sort(homes)
			owed = min(owed, len(homes))
		}
		result[string(power)] = Adjustment{owed, homes}
	}
	return result
}

// playAdjustments builds and disbands. Orders count in the order they are given, so one too many
// is one of the last. A power that orders too few disbands loses its farthest units.
func playAdjustments(b *board.Board, r Request) (*Result, error) {
	s, err := newState(b, newPhase(godip.Fall, godip.Adjustment), r.Units, r.SupplyCenters)
	if err != nil {
		return nil, err
	}
	give := func(order godip.Adjudicator) bool {
		_, err := order.Validate(s)
		return err == nil && s.SetOrder(order.Targets()[0], order) == nil
	}
	builds, disbands := []Unit{}, map[godip.Nation]int{}
	for i, order := range r.Orders {
		unitType, err := board.UnitType(order.UnitType)
		if err != nil {
			return nil, err
		}
		node, at, power := b.Node(order.UnitType, order.Origin, order.Coast), time.Unix(int64(i), 0), godip.Nation(order.Power)
		switch order.Type {
		case Build:
			if owner, _, _ := s.SupplyCenter(node); owner == power && give(orders.Build(node, unitType, at)) {
				province, coast := board.Name(node)
				builds = append(builds, Unit{Power: order.Power, Type: order.UnitType, Province: province, Coast: coast})
			}
		case Disband:
			if unit, _, _ := s.Unit(node); unit.Nation == power && give(orders.Disband(node, at)) {
				disbands[power]++
			}
		}
	}
	for power, owed := range adjustments(b, s) {
		missing := -owed.Count - disbands[godip.Nation(power)]
		for _, node := range farthest(b, s, godip.Nation(power)) {
			if missing > 0 && give(orders.Disband(node, time.Unix(int64(len(r.Orders)), 0))) {
				missing--
			}
		}
	}
	if err := s.Next(); err != nil {
		return nil, err
	}
	result := &Result{SupplyCenters: r.SupplyCenters, Next: Phase{Spring, r.Phase.Year + 1, Movement}}
	for _, unit := range r.Units {
		_, stays := s.Units()[nodeOf(b, unit)]
		result.Units = append(result.Units, Outcome{
			UnitID: unit.ID, Legal: true, Destroyed: !stays, Province: unit.Province, Coast: unit.Coast,
		})
	}
	for _, unit := range builds {
		if s.Resolutions()[nodeOf(b, unit)] == nil {
			result.Built = append(result.Built, unit)
		}
	}
	return result, nil
}
