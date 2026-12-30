package board

import (
	"fmt"
	"slices"

	"github.com/zond/godip"
)

// Problem is one reason a map cannot be played.
type Problem struct {
	Code     string `json:"code"`
	Message  string `json:"message"`
	Province string `json:"province,omitempty"`
	Power    string `json:"power,omitempty"`
}

// Problems lists everything wrong with the map, in a stable order, so that a map maker sees all
// of it at once. A game that is already being played on the map does not ask.
func (b *Board) Problems() []Problem {
	problems := []Problem{}
	nodes := b.Provinces()
	slices.Sort(nodes)
	for _, node := range nodes {
		problems = append(problems, b.neighborProblems(node)...)
	}
	return append(problems, b.unitProblems()...)
}

func (b *Board) neighborProblems(from godip.Province) (problems []Problem) {
	neighbors := []godip.Province{}
	for to := range b.Edges(from, false) {
		neighbors = append(neighbors, to)
	}
	slices.Sort(neighbors)
	province, _ := Name(from)
	for _, to := range neighbors {
		for _, kind := range []godip.UnitType{godip.Army, godip.Fleet} {
			terrain := terrainFor(kind)
			switch {
			case !b.Edges(from, false)[to][terrain]:
				continue
			case !b.Flags(to)[terrain]:
				problems = append(problems, Problem{
					Code: "IMPOSSIBLE_NEIGHBOR", Province: province,
					Message: fmt.Sprintf("'%s' lists '%s' as a neighbor, where no %s can stand.", from, to, kind),
				})
			case !b.Edges(to, false)[from][terrain]:
				problems = append(problems, Problem{
					Code: "ONE_WAY_NEIGHBOR", Province: province,
					Message: fmt.Sprintf("%s can go from '%s' to '%s' but not back.", kind, from, to),
				})
			}
		}
	}
	return problems
}

func (b *Board) unitProblems() (problems []Problem) {
	taken := map[string]bool{}
	for _, unit := range b.spec.StartingUnits {
		node := b.Node(unit.UnitType, unit.Province, unit.Coast)
		kind, err := UnitType(unit.UnitType)
		problem := Problem{Province: unit.Province, Power: unit.Power}
		switch {
		case err != nil || !b.Flags(node)[terrainFor(kind)]:
			problem.Code = "MISPLACED_UNIT"
			problem.Message = fmt.Sprintf("No unit of type '%s' can start in '%s'.", unit.UnitType, node)
		case !slices.Contains(b.powers, godip.Nation(unit.Power)):
			problem.Code = "UNKNOWN_UNIT_POWER"
			problem.Message = fmt.Sprintf("The unit in '%s' belongs to '%s', which the map does not have.", node, unit.Power)
		case taken[unit.Province]:
			problem.Code = "PROVINCE_TAKEN"
			problem.Message = fmt.Sprintf("Two units start in '%s'.", unit.Province)
		default:
			taken[unit.Province] = true
			continue
		}
		problems = append(problems, problem)
	}
	return problems
}
