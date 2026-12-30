package turn

import (
	"slices"

	"github.com/zond/godip"
	"github.com/zond/godip/orders"
)

// move is godip's move, with one ruling put right.
//
// When two units attack each other, all support for the one counts in its defense, even support
// from the other's own country. godip leaves that support out, as it must only when the supported
// unit would dislodge a unit of that country.
type move struct{ godip.Adjudicator }

func (m move) Adjudicate(r godip.Resolver) error {
	if err := m.Adjudicator.Adjudicate(r); err != nil {
		return err
	}
	from, to := m.Targets()[0], m.Targets()[1]
	rival, at, defended := r.Unit(to)
	if !defended || orders.MustConvoy(r, from) {
		return nil
	}
	order, _, _ := r.Order(at)
	if order.Type() != godip.Move || order.Targets()[1].Super() != from.Super() || orders.MustConvoy(r, at) {
		return nil
	}
	attack := orders.MoveSupport(r, from, to, []godip.Nation{rival.Nation})
	if orders.MoveSupport(r, at, order.Targets()[1], nil) >= attack {
		return godip.ErrBounce{Province: at}
	}
	return nil
}

// supportMove is godip's support of a move, with one ruling put right.
//
// An army that attacks the supporter by convoy cuts the support, unless its convoy needs the very
// fleet the supported move attacks. godip looks for a route around that fleet, but when the army
// also borders the supporter it finds the border, which is no convoy, and concludes that there is
// no other route. So it lets stand a support that is cut.
type supportMove struct{ godip.Adjudicator }

func (s supportMove) Adjudicate(r godip.Resolver) error {
	if err := s.Adjudicator.Adjudicate(r); err != nil {
		return err
	}
	supporter, target := s.Targets()[0], s.Targets()[2]
	unit, _, _ := r.Unit(supporter)
	for _, node := range sortedNodes(r.Orders()) {
		order := r.Orders()[node]
		attacker, _, _ := r.Unit(node)
		if order.Type() != godip.Move || order.Targets()[1].Super() != supporter.Super() ||
			node.Super() == target.Super() || attacker.Nation == unit.Nation ||
			!orders.HasEdge(r, attacker.Type, node, order.Targets()[1]) || !orders.MustConvoy(r, node) {
			continue
		}
		around := orders.ConvoyPathFinder{ConvoyPathFilter: orders.ConvoyPathFilter{
			Validator: r, Source: node, Destination: order.Targets()[1],
			MinLengthAtDestination: 1, VerifyConvoyOrders: true, AvoidProvince: &target,
		}}
		if len(around.Any()) < 2 {
			continue
		}
		if _, err := orders.AnyMovePossible(r, attacker.Type, node, order.Targets()[1], true, true, true); err == nil {
			return godip.ErrSupportBroken{Province: node}
		}
	}
	return nil
}

func sortedNodes[V any](m map[godip.Province]V) []godip.Province {
	nodes := make([]godip.Province, 0, len(m))
	for node := range m {
		nodes = append(nodes, node)
	}
	slices.Sort(nodes)
	return nodes
}
