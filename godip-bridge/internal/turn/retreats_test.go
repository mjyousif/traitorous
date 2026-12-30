package turn

import (
	"maps"
	"testing"

	"github.com/mjyousif/traitorous/godip-bridge/internal/board"
	"github.com/mjyousif/traitorous/godip-bridge/internal/maptest"
)

func TestWhereDislodgedUnitsMayGo(t *testing.T) {
	for name, scene := range map[string][]line{
		"not where the attacker came from, nor to an occupied place": lines(
			"FRANCE A BUR - MUN", "MUN",
			"FRANCE A RUH S BUR - MUN", "RUH",
			"GERMANY A MUN", "MUN dislodged by BUR to BOH SIL TYR",
			"GERMANY A BER", "BER",
			"GERMANY A KIE", "KIE",
		),
		"where the attacker came from, if that was by convoy": lines(
			"ENGLAND A HOL - BEL VIA", "BEL",
			"ENGLAND F NTH C HOL - BEL", "NTH",
			"ENGLAND F ENG S HOL - BEL", "ENG",
			"FRANCE A BEL", "BEL dislodged by HOL to BUR HOL PIC RUH",
		),
		"not where a standoff kept others out": lines(
			"FRANCE A BUR - MUN", "MUN",
			"FRANCE A RUH S BUR - MUN", "RUH",
			"GERMANY A MUN", "MUN dislodged by BUR to BER KIE SIL",
			"AUSTRIA A VIE - BOH", "VIE ErrBounce",
			"RUSSIA A GAL - BOH", "GAL ErrBounce",
			"ITALY A TYR", "TYR",
		),
		"where a unit was going that was pushed back by one from there": lines(
			"GERMANY A BER - PRU", "PRU",
			"GERMANY A SIL S BER - PRU", "SIL",
			"RUSSIA A PRU - BER", "PRU ErrBounce dislodged by BER to LVN WAR",
			"GERMANY F KIE", "KIE dislodged by HEL to BAL BER HOL",
			"ENGLAND F HEL - KIE", "KIE",
			"ENGLAND F DEN S HEL - KIE", "DEN",
		),
		"to either coast": lines(
			"FRANCE F MAR - LYO", "LYO",
			"FRANCE F TYS S MAR - LYO", "TYS",
			"ITALY F LYO", "LYO dislodged by MAR to PIE SPA/SC TUS WES",
			"FRANCE F GAS - MAO", "MAO",
			"FRANCE F ENG S GAS - MAO", "ENG",
			"ITALY F MAO", "MAO dislodged by GAS to BRE IRI NAF NAO POR SPA/NC SPA/SC WES",
		),
		"nowhere": lines(
			"FRANCE F WES - TUN", "TUN",
			"FRANCE F ION S WES - TUN", "ION",
			"FRANCE A NAF", "NAF",
			"ITALY A TUN", "TUN dislodged by WES destroyed",
		),
	} {
		t.Run(name, func(t *testing.T) { check(t, scene) })
	}
}

// A retreat phase with nobody left to retreat is not played.
func TestRetreatPhaseComesOnlyWhenSomeoneCanRetreat(t *testing.T) {
	attack := lines("FRANCE F WES - TUN", "TUN", "FRANCE F ION S WES - TUN", "ION")
	for want, scene := range map[Phase][]line{
		{Fall, 1901, Movement}:   append(lines("FRANCE A NAF", "NAF", "ITALY A TUN", "TUN dislodged by WES destroyed"), attack...),
		{Spring, 1901, Retreats}: append(lines("ITALY A TUN", "TUN dislodged by WES to NAF"), attack...),
	} {
		if next := check(t, scene).Next; next != want {
			t.Errorf("next is %v, want %v", next, want)
		}
	}
}

func TestRetreats(t *testing.T) {
	army := func(id, power, province string) Unit {
		return Unit{ID: id, Power: power, Type: board.Army, Province: province, Dislodged: true}
	}
	to := func(unit Unit, target, coast string) Order {
		return Order{UnitID: unit.ID, Power: unit.Power, Type: Retreat, UnitType: unit.Type, Origin: unit.Province,
			Target: target, Coast: coast}
	}
	bel, mun := army("bel", "FRANCE", "BEL"), army("mun", "GERMANY", "MUN")
	mao := Unit{ID: "mao", Power: "ITALY", Type: board.Fleet, Province: "MAO", Dislodged: true}
	attacker := Unit{ID: "attacker", Power: "ENGLAND", Type: board.Army, Province: "BEL"}
	for name, test := range map[string]struct {
		orders []Order
		open   map[string][]string
		want   map[string]string
	}{
		"units go where they are ordered": {
			[]Order{to(bel, "PIC", ""), to(mun, "BER", ""), to(mao, "SPA", "NC")}, nil,
			map[string]string{"bel": "PIC", "mun": "BER", "mao": "SPA/NC"},
		},
		"two that go to one place are both destroyed": {
			[]Order{to(bel, "RUH", ""), to(mun, "RUH", "")}, nil,
			map[string]string{"bel": "BEL ErrBounce destroyed", "mun": "MUN ErrBounce destroyed", "mao": "MAO destroyed"},
		},
		"nor can one go where it may not": {
			[]Order{to(bel, "PIC", ""), to(mun, "TYR", ""), to(mao, "SPA", "")},
			map[string][]string{"bel": {"HOL", "RUH"}, "mun": {"TYR"}, "mao": {"SPA/NC"}},
			map[string]string{
				"bel": "BEL illegal ErrIllegalRetreat destroyed", "mun": "TYR",
				"mao": "MAO illegal ErrIllegalRetreat destroyed",
			},
		},
		"a unit may disband": {
			[]Order{{UnitID: "bel", Power: "FRANCE", Type: Disband, UnitType: board.Army, Origin: "BEL"}}, nil,
			map[string]string{"bel": "BEL destroyed", "mun": "MUN destroyed", "mao": "MAO destroyed"},
		},
	} {
		t.Run(name, func(t *testing.T) {
			result, err := Play(board.New(maptest.Load(t, maptest.Classical)), Request{
				Phase: Phase{Spring, 1905, Retreats}, Units: []Unit{attacker, bel, mun, mao}, Orders: test.orders, Retreats: test.open,
			})
			if err != nil {
				t.Fatal(err)
			}
			got := map[string]string{}
			for _, outcome := range result.Units {
				got[outcome.UnitID] = tell(outcome)
			}
			if !maps.Equal(got, test.want) {
				t.Errorf("got  %v\nwant %v", got, test.want)
			}
			if want := (Phase{Fall, 1905, Movement}); result.Next != want {
				t.Errorf("next is %v, want %v", result.Next, want)
			}
		})
	}
}
