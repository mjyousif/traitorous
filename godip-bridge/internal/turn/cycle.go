package turn

import (
	"fmt"

	"github.com/zond/godip"
)

// breakCycle settles orders that depend on each other in a circle, by the rulebook: units that
// only move all move on, and in a convoy paradox the convoys fail (Szykman's rule).
func breakCycle(s godip.State, cycle []godip.Province) error {
	onlyMoves, convoys := true, 0
	for _, node := range cycle {
		order, _, ok := s.Order(node)
		if !ok {
			continue
		}
		if order.Type() == godip.Convoy {
			s.SetResolution(node, godip.ErrConvoyParadox)
			convoys++
		}
		onlyMoves = onlyMoves && order.Type() == godip.Move
	}
	if onlyMoves {
		for _, node := range cycle {
			s.SetResolution(node, nil)
		}
		return nil
	}
	if convoys == 0 {
		return fmt.Errorf("orders depend on each other in a circle: %v", cycle)
	}
	return nil
}
