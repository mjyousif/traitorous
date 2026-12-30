package turn

import (
	"github.com/zond/godip"
	"github.com/zond/godip/orders"

	"github.com/mjyousif/traitorous/godip-bridge/internal/board"
)

// movementOrder is a unit's order as godip plays it, or why the unit cannot carry it out.
//
// Only the board counts, never what other units are ordered to do. godip's own check has the last
// word; the ones added here are for orders it accepts although they can never do what they say.
func movementOrder(
	b *board.Board, v godip.Validator, seas seaway, unit Unit, order Order,
) (godip.Adjudicator, error) {
	if order.UnitType != unit.Type || order.Origin != unit.Province {
		return nil, godip.ErrMissingUnit
	}
	node, of, target := nodeOf(b, unit), godip.Province(order.Of), godip.Province(order.Target)
	var result godip.Adjudicator
	switch order.Type {
	case Hold:
		result = orders.Hold(node)
	case Move:
		if unit.Type == board.Fleet {
			target = target.Join(godip.Province(order.Coast))
		}
		march := orders.Move(node, target)
		if order.ViaConvoy {
			if unit.Type != board.Army {
				return nil, godip.ErrIllegalConvoyUnit
			}
			if !hasConvoyRoute(v, node, target, nil) {
				return nil, godip.ErrMissingConvoyPath
			}
			march.ViaConvoy()
		}
		result = move{march}
	case Support:
		switch {
		case of == node.Super():
			return nil, godip.ErrInvalidTarget
		case of == target:
			result = orders.SupportHold(node, of)
		case needsConvoyBy(v, node, of, target):
			return nil, godip.ErrIllegalSupportMove
		default:
			result = supportMove{orders.SupportMove(node, of, target)}
		}
	case Convoy:
		if !b.Flags(target)[godip.Land] || !seas.joins(node, of, target) {
			return nil, godip.ErrIllegalConvoyPath
		}
		result = orders.Convoy(node, of, target)
	default:
		return nil, godip.ErrInvalidPhase
	}
	if _, err := result.Validate(v); err != nil {
		return nil, err
	}
	return result, nil
}

// needsConvoyBy says whether an army could only get where a unit supports it if that same unit
// carried it. A fleet cannot do both.
func needsConvoyBy(v godip.Validator, supporter, of, target godip.Province) bool {
	unit, at, _ := v.Unit(of)
	return unit.Type == godip.Army &&
		!orders.HasEdge(v, godip.Army, at, target) &&
		hasConvoyRoute(v, of, target, nil) &&
		!hasConvoyRoute(v, of, target, &supporter)
}
