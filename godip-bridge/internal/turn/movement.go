package turn

import (
	"errors"
	"maps"

	"github.com/zond/godip"
	"github.com/zond/godip/orders"
	"github.com/zond/godip/state"

	"github.com/mjyousif/traitorous/godip-bridge/internal/board"
)

// movement is the board at the start of a movement phase, and what each unit is about to do.
type movement struct {
	board   *board.Board
	season  godip.Season
	units   []Unit
	centers map[string]string
	seas    seaway
	// orders holds what every unit does, by node. A unit whose order it cannot carry out holds
	// instead, and illegal says why.
	orders  map[godip.Province]godip.Adjudicator
	illegal map[godip.Province]error
}

func newMovement(b *board.Board, season godip.Season, r Request) (*movement, error) {
	s, err := newState(b, newPhase(season, godip.Movement), r.Units, r.SupplyCenters)
	if err != nil {
		return nil, err
	}
	m := &movement{
		board: b, season: season, units: r.Units, centers: r.SupplyCenters, seas: newSeaway(s),
		orders:  map[godip.Province]godip.Adjudicator{},
		illegal: map[godip.Province]error{},
	}
	byUnit := r.ordersByUnit()
	for _, unit := range r.Units {
		if unit.Dislodged {
			continue
		}
		node := nodeOf(b, unit)
		m.orders[node] = orders.Hold(node)
		order, ordered := byUnit[unit.ID]
		if !ordered || order.Type == Hold {
			continue
		}
		legal, err := movementOrder(b, s, m.seas, unit, order)
		if err != nil {
			m.illegal[node] = err
			continue
		}
		m.orders[node] = legal
	}
	return m, nil
}

// playMovement moves units and finds out who was dislodged. The retreat phase is skipped when
// nobody can retreat.
func playMovement(b *board.Board, r Request) (*Result, error) {
	season, err := r.Phase.season()
	if err != nil {
		return nil, err
	}
	m, err := newMovement(b, season, r)
	if err != nil {
		return nil, err
	}
	p, err := m.play()
	if err != nil {
		return nil, err
	}
	units := p.outcomes()
	for _, unit := range units {
		if len(unit.Retreats) > 0 {
			next := Phase{r.Phase.Season, r.Phase.Year, Retreats}
			return &Result{Units: units, SupplyCenters: r.SupplyCenters, Next: next}, nil
		}
	}
	if err := p.after.Next(); err != nil {
		return nil, err
	}
	return advance(b, r, p.after, units), nil
}

// play resolves the orders. godip has an army whose own country's fleet is ordered to convoy it
// go by sea or not at all. Here, as players of this app know it, an army that borders its target
// still crosses the border when that convoy falls through. Only an army ordered "via convoy" that
// had a whole chain of fleets ordered to carry it depends on them.
//
// The exception is an army whose crossing by land would save its own convoy: that is a paradox,
// and the army stays.
func (m *movement) play() (*played, error) {
	byLand, stays := map[godip.Province]bool{}, map[godip.Province]bool{}
	for {
		p, err := m.resolve(byLand)
		if err != nil {
			return nil, err
		}
		settled := true
		for node := range m.orders {
			switch {
			case byLand[node] && p.convoyHolds(node):
				delete(byLand, node)
				stays[node], settled = true, false
			case !byLand[node] && !stays[node] && p.stranded(node):
				byLand[node], settled = true, false
			}
		}
		if settled {
			return p, nil
		}
	}
}

// resolve plays the orders once. The armies in byLand ignore their own country's convoys.
func (m *movement) resolve(byLand map[godip.Province]bool) (*played, error) {
	convoyed := map[godip.Province]bool{}
	s, err := newState(m.board, observed{newPhase(m.season, godip.Movement), convoyed}, m.units, m.centers)
	if err != nil {
		return nil, err
	}
	for node, order := range m.orders {
		if order.Type() == godip.Convoy && byLand[order.Targets()[1]] {
			order = orders.Hold(node)
		}
		if err := s.SetOrder(node, order); err != nil {
			return nil, err
		}
	}
	if err := s.Next(); err != nil {
		return nil, err
	}
	p := &played{
		movement: m, after: s, convoyed: convoyed, byLand: maps.Clone(byLand),
		origin: map[godip.Province]godip.Province{},
	}
	for node := range m.orders {
		if p.moved(node) {
			p.origin[m.orders[node].Targets()[1].Super()] = node
		}
	}
	return p, nil
}

// observed is a phase that notes which armies go by convoy. godip decides that but keeps it to
// itself.
type observed struct {
	godip.Phase
	convoyed map[godip.Province]bool
}

func (o observed) PreProcess(s godip.State) error {
	for node := range s.Orders() {
		o.convoyed[node] = orders.MustConvoy(s, node)
	}
	return o.Phase.PreProcess(s)
}

// played is a movement phase once godip has resolved it.
type played struct {
	*movement
	after *state.State
	// convoyed has the armies that went by sea, and byLand those whose convoy fell through.
	convoyed map[godip.Province]bool
	byLand   map[godip.Province]bool
	// origin is the node each arriving unit came from, by the province it moved into.
	origin map[godip.Province]godip.Province
}

func (p *played) err(node godip.Province) error {
	return p.after.Resolutions()[node]
}

func (p *played) moved(node godip.Province) bool {
	return p.orders[node].Type() == godip.Move && p.err(node) == nil
}

// dislodgedBy is where the unit came from that took the place of the one at `node`, if any did.
func (p *played) dislodgedBy(node godip.Province) (attacker godip.Province, dislodged bool) {
	attacker, taken := p.origin[node.Super()]
	return attacker, taken && !p.moved(node)
}

// stranded says whether an army that was left without its convoy may cross the border instead.
func (p *played) stranded(node godip.Province) bool {
	order := p.orders[node]
	if order.Type() != godip.Move || !errors.Is(p.err(node), godip.ErrMissingConvoyPath) {
		return false
	}
	target := order.Targets()[1]
	bound := order.Flags()[godip.ViaConvoy] && p.convoyOf(node, target).connects(node.Super(), target.Super())
	return !bound && p.board.Borders(godip.Army, node, target)
}

// convoyHolds says whether fleets that were not dislodged were ordered to carry this army all the
// way to where it is going.
func (p *played) convoyHolds(node godip.Province) bool {
	target := p.orders[node].Targets()[1]
	return p.convoyOf(node, target).only(func(sea godip.Province) bool {
		_, dislodged := p.dislodgedBy(sea)
		return !dislodged
	}).connects(node.Super(), target.Super())
}

// convoyOf is the seas whose fleets are ordered to carry an army to a province.
func (p *played) convoyOf(army, target godip.Province) seaway {
	return p.seas.only(func(sea godip.Province) bool {
		order := p.orders[sea]
		return order.Type() == godip.Convoy && order.Targets()[1].Super() == army.Super() &&
			order.Targets()[2].Super() == target.Super()
	})
}
