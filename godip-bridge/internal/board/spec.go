// Package board turns a Map Pack's nodes.json into a graph godip can play on.
//
// Every map takes this one path: the built-in packs, and the maps players draw in Map Studio.
// None of godip's own compiled-in variants is used.
package board

// Province types, as nodes.json spells them.
const (
	Land       = "LAND"
	Coast      = "COAST"
	Sea        = "SEA"
	Impassable = "IMPASSABLE"
)

// Spec is the part of a Map Pack's nodes.json that the rules need. Other keys are ignored.
type Spec struct {
	Powers        []PowerSpec             `json:"powers"`
	Provinces     map[string]ProvinceSpec `json:"provinces"`
	StartingUnits []StartingUnitSpec      `json:"startingUnits"`
}

// PowerSpec is one playable country.
type PowerSpec struct {
	ID string `json:"id"`
}

// ProvinceSpec is one province and what its neighbors are.
//
// FleetAdj is keyed by the coast a fleet stands on, or "" where the province has no named coasts.
// Its entries name a coast where the neighbor has them ("SPA/NC").
type ProvinceSpec struct {
	Type           string              `json:"type"`
	IsSupplyCenter bool                `json:"isSupplyCenter"`
	HomePower      string              `json:"homePower"`
	Coasts         []string            `json:"coasts"`
	ArmyAdj        []string            `json:"armyAdj"`
	FleetAdj       map[string][]string `json:"fleetAdj"`
}

// StartingUnitSpec is a unit on the board when a game begins.
type StartingUnitSpec struct {
	Power    string `json:"power"`
	UnitType string `json:"unitType"`
	Province string `json:"province"`
	Coast    string `json:"coast"`
}
