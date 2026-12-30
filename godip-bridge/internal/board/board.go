package board

import (
	"fmt"
	"slices"
	"strings"

	"github.com/zond/godip"
	"github.com/zond/godip/graph"
)

// Unit type letters, as orders and nodes.json spell them.
const (
	Army  = "A"
	Fleet = "F"
)

// Board is a map as godip sees it: a graph whose nodes are provinces and their coasts.
type Board struct {
	*graph.Graph
	spec   Spec
	powers []godip.Nation
}

// New builds the graph. A flaw in the map never keeps it from being built: a neighbor that does
// not exist is a node no unit can enter. Problems finds such flaws.
func New(spec Spec) *Board {
	b := &Board{Graph: graph.New(), spec: spec}
	for _, power := range spec.Powers {
		b.powers = append(b.powers, godip.Nation(power.ID))
	}
	slices.Sort(b.powers)
	for id, province := range spec.Provinces {
		b.addProvince(godip.Province(id), province)
	}
	return b
}

// addProvince adds a province's nodes and the edges leading out of it.
//
// An army stands on the province itself and a fleet on one of its coasts, so a province with
// named coasts is land only and each coast is sea only. Anywhere else they share one node.
func (b *Board) addProvince(id godip.Province, province ProvinceSpec) {
	node := b.Prov(id)
	switch {
	case province.Type == Sea:
		node.Flag(godip.Sea)
	case province.Type == Land, province.Type == Coast && len(province.Coasts) > 0:
		node.Flag(godip.Land)
	case province.Type == Coast:
		node.Flag(godip.Coast...)
	}
	if province.IsSupplyCenter {
		owner := godip.Neutral
		if province.HomePower != "" {
			owner = godip.Nation(province.HomePower)
		}
		node.SC(owner)
	}
	for _, coast := range province.Coasts {
		b.Prov(id.Join(godip.Province(coast))).Flag(godip.Sea)
	}
	for from, to := range edges(id, province) {
		for target, flags := range to {
			// Conn replaces an edge that is already there, so each is added once, with all its flags.
			b.Prov(from).Conn(target, flags...)
		}
	}
}

// edges lists where units can go from each node of a province, and whether by land, sea or both.
func edges(id godip.Province, province ProvinceSpec) map[godip.Province]map[godip.Province][]godip.Flag {
	result := map[godip.Province]map[godip.Province][]godip.Flag{}
	add := func(from godip.Province, to string, flag godip.Flag) {
		if result[from] == nil {
			result[from] = map[godip.Province][]godip.Flag{}
		}
		target := godip.Province(strings.ToUpper(strings.TrimSpace(to))) // As the app reads it.
		if !slices.Contains(result[from][target], flag) {
			result[from][target] = append(result[from][target], flag)
		}
	}
	for _, neighbor := range province.ArmyAdj {
		add(id, neighbor, godip.Land)
	}
	for coast, neighbors := range province.FleetAdj {
		for _, neighbor := range neighbors {
			add(id.Join(godip.Province(coast)), neighbor, godip.Sea)
		}
	}
	return result
}

// Nations lists every country of the map, in alphabetical order. godip's own graph only knows
// those with a home center, which would leave the units of a country without one on the board
// through any winter.
func (b *Board) Nations() []godip.Nation {
	return b.powers
}

// StartingUnits lists the units on the board when a game begins.
func (b *Board) StartingUnits() []StartingUnitSpec {
	return b.spec.StartingUnits
}

// Node is where a unit of this type stands in a province: a fleet on the coast named, if the
// province has named coasts, and anything else on the province itself.
func (b *Board) Node(unitType, province, coast string) godip.Province {
	if unitType == Fleet && coast != "" && len(b.spec.Provinces[province].Coasts) > 0 {
		return godip.Province(province).Join(godip.Province(coast))
	}
	return godip.Province(province)
}

// Borders says whether a unit of this type can go straight from one node to another.
func (b *Board) Borders(unitType godip.UnitType, from, to godip.Province) bool {
	terrain := terrainFor(unitType)
	return b.Flags(to)[terrain] && b.Edges(from, false)[to][terrain]
}

// terrainFor is what a node needs for a unit of this type to stand there.
func terrainFor(unitType godip.UnitType) godip.Flag {
	if unitType == godip.Fleet {
		return godip.Sea
	}
	return godip.Land
}

// Neighbors lists where a unit of this type can go straight from a node, in alphabetical order.
func (b *Board) Neighbors(unitType godip.UnitType, from godip.Province) []godip.Province {
	neighbors := []godip.Province{}
	for to := range b.Edges(from, false) {
		if b.Borders(unitType, from, to) {
			neighbors = append(neighbors, to)
		}
	}
	slices.Sort(neighbors)
	return neighbors
}

// Name spells a node the way the app does, with an empty coast where there is none.
func Name(node godip.Province) (province, coast string) {
	province, coast, _ = strings.Cut(string(node), "/")
	return province, coast
}

// UnitType is godip's name for a unit type letter.
func UnitType(letter string) (godip.UnitType, error) {
	switch letter {
	case Army:
		return godip.Army, nil
	case Fleet:
		return godip.Fleet, nil
	}
	return "", fmt.Errorf("unknown unit type %q", letter)
}
