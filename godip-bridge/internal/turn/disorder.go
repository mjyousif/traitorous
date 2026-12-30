package turn

import (
	"cmp"
	"math"
	"slices"

	"github.com/zond/godip"

	"github.com/mjyousif/traitorous/godip-bridge/internal/board"
)

// farthest lists a power's units in the order it loses them when it does not choose: the
// farthest from its home centers first, then fleets before armies, then by name.
//
// godip has this rule too, but lets a fleet count spaces on land. In the rulebook only an army
// may count any space, as it can be convoyed.
func farthest(b *board.Board, v godip.Validator, power godip.Nation) []godip.Province {
	units, distance := []godip.Province{}, map[godip.Province]int{}
	for node, unit := range v.Units() {
		if unit.Nation == power {
			units = append(units, node)
			distance[node] = distanceHome(b, unit, node)
		}
	}
	slices.SortFunc(units, func(one, other godip.Province) int {
		return cmp.Or(
			cmp.Compare(distance[other], distance[one]),
			-cmp.Compare(v.Units()[one].Type, v.Units()[other].Type), // "Fleet" is after "Army".
			cmp.Compare(one, other),
		)
	})
	return units
}

// distanceHome counts the moves a unit needs to reach the nearest home center of its power.
func distanceHome(b *board.Board, unit godip.Unit, from godip.Province) int {
	homes := b.SCs(unit.Nation)
	seen, reached := map[godip.Province]bool{from: true}, []godip.Province{from}
	for distance := 0; len(reached) > 0; distance++ {
		next := []godip.Province{}
		for _, node := range reached {
			if slices.Contains(homes, node.Super()) {
				return distance
			}
			for _, to := range steps(b, unit.Type, node) {
				if !seen[to] {
					seen[to] = true
					next = append(next, to)
				}
			}
		}
		reached = next
	}
	return math.MaxInt
}

// steps lists the spaces next to this one on a unit's way home.
func steps(b *board.Board, unitType godip.UnitType, node godip.Province) []godip.Province {
	if unitType == godip.Fleet {
		return b.Neighbors(godip.Fleet, node)
	}
	spaces := []godip.Province{}
	for _, coast := range b.Coasts(node) {
		for to := range b.Edges(coast, false) {
			spaces = append(spaces, to.Super())
		}
	}
	return spaces
}
