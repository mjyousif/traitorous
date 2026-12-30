package turn

import (
	"slices"

	"github.com/zond/godip"
	"github.com/zond/godip/orders"
)

// hasConvoyRoute says whether fleets on the board, whatever their orders, could carry an army
// from one province to another, optionally without the fleet in one sea.
func hasConvoyRoute(v godip.Validator, from, to godip.Province, without *godip.Province) bool {
	route := orders.ConvoyPathFinder{ConvoyPathFilter: orders.ConvoyPathFilter{
		Validator: v, Source: from, Destination: to, MinLengthAtDestination: 1, AvoidProvince: without,
	}}
	return len(route.Any()) > 1
}

// seaway is what each sea with a fleet in it touches: other such seas, and shores.
type seaway map[godip.Province][]godip.Province

func newSeaway(v godip.Validator) seaway {
	s := seaway{}
	for node, unit := range v.Units() {
		if unit.Type != godip.Fleet || v.Graph().AllFlags(node)[godip.Land] {
			continue
		}
		for neighbor := range v.Graph().Edges(node, false) {
			s[node] = append(s[node], neighbor.Super())
		}
	}
	return s
}

// only keeps the seas that pass a test.
func (s seaway) only(keep func(sea godip.Province) bool) seaway {
	kept := seaway{}
	for sea, touches := range s {
		if keep(sea) {
			kept[sea] = touches
		}
	}
	return kept
}

// connects says whether the fleets could carry an army between two shores at all.
func (s seaway) connects(one, other godip.Province) bool {
	for sea, touches := range s {
		if slices.Contains(touches, one) && s.reaches(sea, "", other) {
			return true
		}
	}
	return false
}

// joins says whether the fleet in `via` stands on some route that carries an army between two
// shores without crossing any sea twice, however long the route is.
//
// godip only asks that some route exists, so it also accepts a convoy by a fleet that is on none.
// `via` is on one if two ways lead out of it, one to each shore, that share no other sea. By
// Menger's theorem that is so unless losing a single sea would cut `via` off from both shores.
func (s seaway) joins(via, one, other godip.Province) bool {
	if one == other || !s.reaches(via, "", one) || !s.reaches(via, "", other) {
		return false
	}
	for sea := range s {
		if sea != via && !s.reaches(via, sea, one, other) {
			return false
		}
	}
	return true
}

// reaches says whether fleets could pass an army on from `via` to any of these shores without
// using the sea `without`.
func (s seaway) reaches(via, without godip.Province, shores ...godip.Province) bool {
	seen := map[godip.Province]bool{via: true, without: true}
	for queue := []godip.Province{via}; len(queue) > 0; queue = queue[1:] {
		for _, next := range s[queue[0]] {
			if slices.Contains(shores, next) {
				return true
			}
			if _, fleet := s[next]; fleet && !seen[next] {
				seen[next] = true
				queue = append(queue, next)
			}
		}
	}
	return false
}
