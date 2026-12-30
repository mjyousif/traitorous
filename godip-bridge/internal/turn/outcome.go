package turn

import (
	"errors"
	"strings"

	"github.com/zond/godip"

	"github.com/mjyousif/traitorous/godip-bridge/internal/board"
)

// Outcome is what became of a unit and of its order.
type Outcome struct {
	UnitID string `json:"unitId"`
	// Legal is false for an order the unit could not carry out on this board, whatever anyone
	// else did. The unit held instead.
	Legal bool `json:"legal"`
	// Error is godip's name for why the order was illegal or failed.
	Error string `json:"error,omitempty"`
	// Void marks a support or convoy that matched nothing: the other unit did something else. A
	// void support without an Error would have helped dislodge a unit of its own country.
	Void bool `json:"void,omitempty"`
	// Dislodged units stay where they are until they retreat. One without Retreats is destroyed.
	Dislodged   bool     `json:"dislodged,omitempty"`
	DislodgedBy string   `json:"dislodgedBy,omitempty"`
	Retreats    []string `json:"retreats,omitempty"`
	// Destroyed units are off the board.
	Destroyed bool `json:"destroyed,omitempty"`
	// Province and Coast are where the unit stands after the phase.
	Province string `json:"province"`
	Coast    string `json:"coast,omitempty"`
}

// errorName is the name godip gives an error, without the province some of them carry: which of
// several rivals a bounce names depends on the order godip happens to look at them in.
func errorName(err error) string {
	if err == nil {
		return ""
	}
	name, _, _ := strings.Cut(err.Error(), ":")
	return name
}

// outcomes reports on every unit, in the order they were given.
func (p *played) outcomes() []Outcome {
	result := make([]Outcome, 0, len(p.units))
	for _, unit := range p.units {
		if !unit.Dislodged {
			result = append(result, p.outcome(unit))
		}
	}
	return result
}

func (p *played) outcome(unit Unit) Outcome {
	node := nodeOf(p.board, unit)
	order := p.orders[node]
	result := Outcome{UnitID: unit.ID, Legal: true, Error: errorName(p.err(node))}
	if err, illegal := p.illegal[node]; illegal {
		result.Legal, result.Error = false, errorName(err)
	}
	attacker, dislodged := p.dislodgedBy(node)
	if dislodged {
		result.Dislodged, result.DislodgedBy = true, string(attacker.Super())
		unitType, _ := board.UnitType(unit.Type)
		result.Retreats = p.retreats(unitType, node)
		result.Destroyed = len(result.Retreats) == 0
	}
	switch order.Type() {
	case godip.Support:
		if p.mismatched(node) {
			result.Void, result.Error = true, errorName(godip.ErrInvalidSupporteeOrder)
		} else if result.Error == "" {
			result.Void = p.againstOwnUnit(node)
		}
	case godip.Convoy:
		if !p.wanted(node) {
			result.Void, result.Error = true, errorName(godip.ErrMissingConvoyee)
		} else if result.Error == "" && (dislodged || !p.convoyHolds(order.Targets()[1])) {
			result.Error = errorName(godip.ErrConvoyDislodged{})
		}
	}
	at := node
	if p.moved(node) {
		at = order.Targets()[1]
	}
	result.Province, result.Coast = board.Name(at)
	return result
}

// mismatched says whether a support was for something the other unit did not do.
func (p *played) mismatched(node godip.Province) bool {
	targets := p.orders[node].Targets()
	supported := p.nodeIn(targets[1])
	order := p.orders[supported]
	if len(targets) == 2 {
		return order.Type() == godip.Move
	}
	if order.Type() != godip.Move || order.Targets()[1].Super() != targets[2].Super() {
		return true
	}
	return p.err(node) == nil && errors.Is(p.err(supported), godip.ErrMissingConvoyPath)
}

// againstOwnUnit says whether all a support could have done is help dislodge a unit of its own
// country, which it may not. A support that held off a rival attack still did its part.
func (p *played) againstOwnUnit(supporter godip.Province) bool {
	targets := p.orders[supporter].Targets()
	if len(targets) == 2 {
		return false
	}
	attacker, occupant := p.nodeIn(targets[1]), p.nodeIn(targets[2])
	if _, occupied := p.orders[occupant]; !occupied || p.moved(occupant) || p.powerAt(supporter) != p.powerAt(occupant) {
		return false
	}
	strength := p.support(attacker)
	if p.orders[occupant].Type() != godip.Move || p.headToHead(attacker, occupant) {
		if p.support(occupant) >= strength {
			return false
		}
	}
	for node, order := range p.orders {
		rival := node != attacker && order.Type() == godip.Move && order.Targets()[1].Super() == targets[2].Super()
		if rival && !errors.Is(p.err(node), godip.ErrMissingConvoyPath) && p.support(node) >= strength {
			return false
		}
	}
	return true
}

// headToHead says whether two units attacked each other over their border.
func (p *played) headToHead(one, other godip.Province) bool {
	for from, to := range map[godip.Province]godip.Province{one: other, other: one} {
		order, ok := p.orders[from]
		if !ok || order.Type() != godip.Move || order.Targets()[1].Super() != to.Super() || p.convoyed[from] {
			return false
		}
	}
	return true
}

// support counts the supports a unit was given for what it did.
func (p *played) support(node godip.Province) int {
	want := []godip.Province{node.Super()}
	if order := p.orders[node]; order.Type() == godip.Move {
		want = append(want, order.Targets()[1].Super())
	}
	count := 0
	for supporter, order := range p.orders {
		if order.Type() != godip.Support || p.err(supporter) != nil || len(order.Targets()) != len(want)+1 {
			continue
		}
		if order.Targets()[1].Super() == want[0] && order.Targets()[len(want)].Super() == want[len(want)-1] {
			count++
		}
	}
	return count
}

// wanted says whether a convoying fleet was on a route of fleets ordered to carry an army that
// meant to go that way.
func (p *played) wanted(node godip.Province) bool {
	targets := p.orders[node].Targets()
	army, target := targets[1], targets[2]
	order, ordered := p.orders[army]
	if !ordered || order.Type() != godip.Move || order.Targets()[1].Super() != target.Super() {
		return false
	}
	return (p.convoyed[army] || p.byLand[army]) && p.convoyOf(army, target).joins(node, army.Super(), target.Super())
}

// retreats lists where a dislodged unit can go: neighbors that are empty, that no standoff left
// empty, and that its attacker did not come from, unless that came by convoy.
func (p *played) retreats(unitType godip.UnitType, node godip.Province) []string {
	attacker := p.origin[node.Super()]
	open := []string{}
	for _, to := range p.board.Neighbors(unitType, node) {
		cameFrom := to.Super() == attacker.Super() && !p.convoyed[attacker]
		if !cameFrom && !p.occupied(to) && !p.contested(to) {
			open = append(open, string(to))
		}
	}
	return open
}

// occupied says whether a unit stands in a province after the moves, dislodged ones aside.
func (p *played) occupied(node godip.Province) bool {
	if _, arrived := p.origin[node.Super()]; arrived {
		return true
	}
	stood := p.nodeIn(node)
	_, ok := p.orders[stood]
	return ok && !p.moved(stood)
}

// contested says whether a standoff kept units out of a province. A unit dislodged head to head
// by the one that came from there has no part in it.
func (p *played) contested(node godip.Province) bool {
	for mover, order := range p.orders {
		var bounce godip.ErrBounce
		if order.Type() != godip.Move || order.Targets()[1].Super() != node.Super() || !errors.As(p.err(mover), &bounce) {
			continue
		}
		if attacker, dislodged := p.dislodgedBy(mover); !dislodged || !p.headToHead(mover, attacker) {
			return true
		}
	}
	return false
}

// nodeIn is the node of the unit standing in a province at the start of the phase.
func (p *played) nodeIn(province godip.Province) godip.Province {
	for _, node := range p.board.Coasts(province) {
		if _, ok := p.orders[node]; ok {
			return node
		}
	}
	return province.Super()
}

func (p *played) powerAt(node godip.Province) string {
	for _, unit := range p.units {
		if !unit.Dislodged && nodeOf(p.board, unit) == node {
			return unit.Power
		}
	}
	return ""
}
