package turn

import (
	"reflect"
	"strings"
	"testing"

	"github.com/mjyousif/traitorous/godip-bridge/internal/board"
	"github.com/mjyousif/traitorous/godip-bridge/internal/maptest"
)

// standing puts units such as "F STP/SC" of one power on the board, with their province as ID.
func standing(power string, places ...string) []Unit {
	units := []Unit{}
	for _, place := range places {
		kind, at, _ := strings.Cut(place, " ")
		province, coast, _ := strings.Cut(at, "/")
		units = append(units, Unit{ID: province, Power: power, Type: kind, Province: province, Coast: coast})
	}
	return units
}

// centers gives provinces to a power.
func centers(power string, provinces ...string) map[string]string {
	owned := map[string]string{}
	for _, province := range provinces {
		owned[province] = power
	}
	return owned
}

// winterOrder is "BUILD F STP/SC" or "DISBAND A WAR".
func winterOrder(power, text string) Order {
	words := strings.Fields(text)
	province, coast, _ := strings.Cut(words[2], "/")
	order := Order{Power: power, Type: words[0], UnitType: words[1], Origin: province, Coast: coast}
	if order.Type == Disband {
		order.UnitID = province
	}
	return order
}

func TestWinter(t *testing.T) {
	for name, test := range map[string]struct {
		units   []string
		centers []string
		orders  []string
		want    string
	}{
		"units are built": {
			[]string{"A WAR"}, []string{"WAR", "MOS", "STP", "SEV"}, []string{"BUILD A MOS", "BUILD F STP/SC"},
			"A WAR, new A MOS, new F STP/SC",
		},
		"one build too many is the last one ordered": {
			[]string{"A WAR"}, []string{"WAR", "MOS", "SEV"}, []string{"BUILD F SEV", "BUILD A MOS", "BUILD A SEV"},
			"A WAR, new F SEV, new A MOS",
		},
		"nothing is built outside an empty home center of one's own": {
			[]string{"A WAR"}, []string{"WAR", "RUM", "BUL", "MOS"},
			[]string{"BUILD A RUM", "BUILD A WAR", "BUILD A SEV", "BUILD F MOS", "BUILD A UKR"}, "A WAR",
		},
		"units are disbanded as ordered": {
			[]string{"A WAR", "A UKR", "F BAL"}, []string{"WAR"}, []string{"DISBAND A WAR", "DISBAND F BAL"}, "A UKR",
		},
		"one disband too many is the last one ordered": {
			[]string{"A WAR", "A UKR"}, []string{"WAR"}, []string{"DISBAND A WAR", "DISBAND A UKR"}, "A UKR",
		},
		"the unit farthest from home goes when none is chosen": {
			[]string{"A WAR", "A SIL", "A TYR"}, []string{"WAR", "MUN"}, nil, "A WAR, A SIL",
		},
		"a fleet goes before an army": {
			[]string{"A FIN", "F BOT", "A LVN"}, []string{"WAR", "SWE"}, nil, "A FIN, A LVN",
		},
		"and otherwise the first by name": {
			[]string{"A UKR", "A LVN", "A FIN"}, []string{"WAR", "SWE"}, nil, "A UKR, A LVN",
		},
		// ADR is four spaces from WAR, but a fleet has to sail five to SEV, as far as TUS is from WAR.
		"a fleet counts only the spaces it can sail": {
			[]string{"A TUS", "F ADR"}, []string{"WAR"}, nil, "A TUS",
		},
	} {
		t.Run(name, func(t *testing.T) {
			r := Request{Phase: Phase{Winter, 1902, Adjustments}, Units: standing("RUSSIA", test.units...),
				SupplyCenters: centers("RUSSIA", test.centers...)}
			for _, order := range test.orders {
				r.Orders = append(r.Orders, winterOrder("RUSSIA", order))
			}
			result, err := Play(board.New(maptest.Load(t, maptest.Classical)), r)
			if err != nil {
				t.Fatal(err)
			}
			left := []string{}
			for i, outcome := range result.Units {
				if !outcome.Destroyed {
					left = append(left, test.units[i])
				}
			}
			for _, unit := range result.Built {
				left = append(left, strings.TrimSuffix("new "+unit.Type+" "+unit.Province+"/"+unit.Coast, "/"))
			}
			if got := strings.Join(left, ", "); got != test.want {
				t.Errorf("got  %s\nwant %s", got, test.want)
			}
			if want := (Phase{Spring, 1903, Movement}); result.Next != want {
				t.Errorf("next is %v, want %v", result.Next, want)
			}
		})
	}
}

func TestNobodyOrdersForAnotherPowerInWinter(t *testing.T) {
	play := func(order string, units []Unit, owned ...string) *Result {
		result, err := Play(board.New(maptest.Load(t, maptest.Classical)), Request{
			Phase: Phase{Winter, 1902, Adjustments}, Units: units, SupplyCenters: centers("RUSSIA", owned...),
			Orders: []Order{winterOrder("ITALY", order)},
		})
		if err != nil {
			t.Fatal(err)
		}
		return result
	}
	if built := play("BUILD A MOS", standing("RUSSIA", "A WAR"), "WAR", "MOS").Built; len(built) > 0 {
		t.Errorf("Italy built %v", built)
	}
	// Left to itself, Russia loses MOS, the first of the two by name.
	if units := play("DISBAND A WAR", standing("RUSSIA", "A WAR", "A MOS"), "WAR").Units; units[0].Destroyed {
		t.Errorf("Italy disbanded the unit in WAR: %v", units)
	}
}

func TestWhatPowersOweInWinter(t *testing.T) {
	b := board.New(maptest.Load(t, maptest.Classical))
	units := append(standing("RUSSIA", "A WAR", "A MOS"), standing("FRANCE", "A PAR", "F BRE", "A SPA")...)
	owned := centers("RUSSIA", "WAR", "MOS", "STP", "RUM", "BUL")
	for province := range centers("FRANCE", "PAR", "BRE") {
		owned[province] = "FRANCE"
	}
	options, err := OptionsFor(b, Request{Units: units, SupplyCenters: owned})
	if err != nil {
		t.Fatal(err)
	}
	for power, want := range map[string]Adjustment{
		"RUSSIA": {1, []string{"STP"}}, // Three centers more than units, but only one place to build.
		"FRANCE": {-1, []string{}},
		"TURKEY": {0, []string{}},
	} {
		if got := options.Adjustments[power]; !reflect.DeepEqual(got, want) {
			t.Errorf("%s owes %v, want %v", power, got, want)
		}
	}
}

func TestCalendar(t *testing.T) {
	even := centers("FRANCE", "PAR")
	for name, test := range map[string]struct {
		at      Phase
		units   []Unit
		centers map[string]string
		want    Phase
	}{
		"spring":                        {Phase{Spring, 1901, Movement}, standing("FRANCE", "A PAR"), even, Phase{Fall, 1901, Movement}},
		"spring retreats":               {Phase{Spring, 1901, Retreats}, standing("FRANCE", "A PAR"), even, Phase{Fall, 1901, Movement}},
		"fall, somebody builds":         {Phase{Fall, 1901, Movement}, nil, even, Phase{Winter, 1901, Adjustments}},
		"fall, nobody has to":           {Phase{Fall, 1901, Movement}, standing("FRANCE", "A PAR"), even, Phase{Spring, 1902, Movement}},
		"fall, centers taken count":     {Phase{Fall, 1901, Retreats}, standing("FRANCE", "A PAR", "A BEL"), even, Phase{Spring, 1902, Movement}},
		"fall, a unit without a center": {Phase{Fall, 1901, Retreats}, standing("ITALY", "A UKR"), even, Phase{Winter, 1901, Adjustments}},
		"winter":                        {Phase{Winter, 1901, Adjustments}, standing("FRANCE", "A PAR"), even, Phase{Spring, 1902, Movement}},
		"before our era":                {Phase{Fall, 0, Movement}, standing("FRANCE", "A PAR"), even, Phase{Spring, 1, Movement}},
	} {
		t.Run(name, func(t *testing.T) {
			b := board.New(maptest.Load(t, maptest.Classical))
			result, err := Play(b, Request{Phase: test.at, Units: test.units, SupplyCenters: test.centers})
			if err != nil {
				t.Fatal(err)
			}
			if result.Next != test.want {
				t.Errorf("next is %v, want %v", result.Next, test.want)
			}
		})
	}
}

func TestCentersChangeHandsOnlyAfterTheFall(t *testing.T) {
	b := board.New(maptest.Load(t, maptest.Classical))
	for season, want := range map[string]string{Spring: "FRANCE", Fall: "GERMANY"} {
		result, err := Play(b, Request{Phase: Phase{season, 1901, Movement}, Units: standing("GERMANY", "A PAR"),
			SupplyCenters: centers("FRANCE", "PAR")})
		if err != nil {
			t.Fatal(err)
		}
		if got := result.SupplyCenters["PAR"]; got != want {
			t.Errorf("after the %s %s owns PAR, want %s", season, got, want)
		}
	}
}

func TestVictory(t *testing.T) {
	for name, test := range map[string]struct {
		season string
		needed int
		owned  []string // France's centers before
		rival  []string // Germany's centers before
		units  []string // France's armies
		want   string
	}{
		"enough centers":                     {Fall, 3, []string{"PAR", "BRE"}, nil, []string{"A BEL"}, "FRANCE"},
		"not before the fall is over":        {Spring, 3, []string{"PAR", "BRE"}, nil, []string{"A BEL"}, ""},
		"one short":                          {Fall, 4, []string{"PAR", "BRE"}, nil, []string{"A BEL"}, ""},
		"no more than a rival":               {Fall, 3, []string{"PAR", "BRE"}, []string{"MUN", "BER", "KIE"}, []string{"A BEL"}, ""},
		"no gain, when a game goes on":       {Fall, 3, []string{"PAR", "BRE", "BEL"}, nil, []string{"A BEL"}, ""},
		"a game without a number of centers": {Fall, 0, []string{"PAR", "BRE"}, nil, []string{"A BEL"}, ""},
	} {
		t.Run(name, func(t *testing.T) {
			owned := centers("FRANCE", test.owned...)
			for _, province := range test.rival {
				owned[province] = "GERMANY"
			}
			result, err := Play(board.New(maptest.Load(t, maptest.Classical)), Request{
				Phase: Phase{test.season, 1910, Movement}, Units: standing("FRANCE", test.units...),
				SupplyCenters: owned, VictoryCenters: test.needed,
			})
			if err != nil {
				t.Fatal(err)
			}
			if result.Winner != test.want {
				t.Errorf("winner is %q, want %q", result.Winner, test.want)
			}
		})
	}
}
