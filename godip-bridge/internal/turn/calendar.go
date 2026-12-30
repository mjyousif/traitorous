package turn

import (
	"fmt"

	"github.com/zond/godip"
	"github.com/zond/godip/state"

	"github.com/mjyousif/traitorous/godip-bridge/internal/board"
)

// season is godip's name for the season of a movement or retreat phase.
func (p Phase) season() (godip.Season, error) {
	switch p.Season {
	case Spring:
		return godip.Spring, nil
	case Fall:
		return godip.Fall, nil
	}
	return "", fmt.Errorf("no %s in %q", p.Type, p.Season)
}

// advance finds the phase that follows once every unit has its place for the season. In the fall
// that is also when centers have changed hands and a winner may be known.
func advance(b *board.Board, r Request, s *state.State, units []Outcome) *Result {
	result := &Result{Units: units, SupplyCenters: map[string]string{}}
	for province, power := range s.SupplyCenters() {
		result.SupplyCenters[string(province)] = string(power)
	}
	if r.Phase.Season == Spring {
		result.Next = Phase{Fall, r.Phase.Year, Movement}
		return result
	}
	result.Winner = winner(r.SupplyCenters, result.SupplyCenters, r.VictoryCenters)
	result.Adjustments = adjustments(b, s)
	for _, adjustment := range result.Adjustments {
		if adjustment.Count != 0 {
			result.Next = Phase{Winter, r.Phase.Year, Adjustments}
			return result
		}
	}
	// A winter in which nobody owes anything is not played.
	result.Adjustments = nil
	result.Next = Phase{Spring, r.Phase.Year + 1, Movement}
	return result
}

// winner is the power that has enough centers, more than any other power, and more than it had
// before. Without one the game goes on.
func winner(before, after map[string]string, needed int) string {
	counts := count(after)
	for power, centers := range counts {
		if needed < 1 || centers < needed || centers <= count(before)[power] {
			continue
		}
		alone := true
		for rival, theirs := range counts {
			alone = alone && (rival == power || theirs < centers)
		}
		if alone {
			return power
		}
	}
	return ""
}

func count(centers map[string]string) map[string]int {
	counts := map[string]int{}
	for _, power := range centers {
		counts[power]++
	}
	return counts
}
