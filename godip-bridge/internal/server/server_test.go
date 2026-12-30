package server

import (
	"bytes"
	"encoding/json"
	"strings"
	"testing"

	"github.com/mjyousif/traitorous/godip-bridge/internal/board"
	"github.com/mjyousif/traitorous/godip-bridge/internal/maptest"
	"github.com/mjyousif/traitorous/godip-bridge/internal/turn"
)

// ask sends lines to the server and gives its replies.
func ask(t *testing.T, lines ...string) []map[string]any {
	t.Helper()
	var out bytes.Buffer
	if err := Serve(strings.NewReader(strings.Join(lines, "\n")+"\n"), &out); err != nil {
		t.Fatal(err)
	}
	replies := []map[string]any{}
	for line := range strings.Lines(out.String()) {
		var reply map[string]any
		if err := json.Unmarshal([]byte(line), &reply); err != nil {
			t.Fatalf("not JSON: %s", line)
		}
		replies = append(replies, reply)
	}
	if len(replies) != len(lines) {
		t.Fatalf("%d replies to %d requests: %v", len(replies), len(lines), replies)
	}
	return replies
}

func body(t *testing.T, asked request) string {
	t.Helper()
	text, err := json.Marshal(asked)
	if err != nil {
		t.Fatal(err)
	}
	return string(text)
}

func TestRepliesFollowTheRequests(t *testing.T) {
	spec := maptest.Load(t, maptest.Classical)
	game := turn.Request{
		Phase:         turn.Phase{Season: turn.Spring, Year: 1901, Type: turn.Movement},
		Units:         []turn.Unit{{ID: "u1", Power: "FRANCE", Type: board.Army, Province: "PAR"}},
		Orders:        []turn.Order{{UnitID: "u1", Power: "FRANCE", Type: turn.Move, UnitType: board.Army, Origin: "PAR", Target: "BUR"}},
		SupplyCenters: map[string]string{"PAR": "FRANCE"},
	}
	replies := ask(t,
		body(t, request{ID: 7, Op: "adjudicate", Map: spec, Request: game}),
		body(t, request{ID: 8, Op: "phase_options", Map: spec, Request: game}),
		body(t, request{ID: 9, Op: "validate_map", Map: spec}),
	)
	for i, id := range []float64{7, 8, 9} {
		if replies[i]["id"] != id || replies[i]["error"] != nil {
			t.Errorf("reply %d is %v", i, replies[i])
		}
	}
	unit := replies[0]["result"].(map[string]any)["units"].([]any)[0].(map[string]any)
	if unit["unitId"] != "u1" || unit["province"] != "BUR" || unit["legal"] != true {
		t.Errorf("the army is %v", unit)
	}
	if _, ok := replies[1]["result"].(map[string]any)["adjustments"].(map[string]any)["TURKEY"]; !ok {
		t.Errorf("options are %v", replies[1])
	}
}

// The backend keeps one of these programs for all its games, so nothing it is asked may end it.
func TestABadRequestSpoilsNothing(t *testing.T) {
	operations["break down"] = func(*board.Board, turn.Request) (any, error) { panic("broken") }
	defer delete(operations, "break down")
	good := body(t, request{ID: 5, Op: "validate_map", Map: maptest.Load(t, maptest.Classical)})
	twoInOnePlace := turn.Request{
		Phase: turn.Phase{Season: turn.Spring, Year: 1901, Type: turn.Movement},
		Units: []turn.Unit{
			{ID: "u1", Power: "FRANCE", Type: board.Army, Province: "PAR"},
			{ID: "u2", Power: "ITALY", Type: board.Army, Province: "PAR"},
		},
	}
	for name, line := range map[string]string{
		"not JSON":        `{"id": 4, "op": `,
		"unknown request": `{"id": 4, "op": "surrender"}`,
		"no phase":        `{"id": 4, "op": "adjudicate"}`,
		"a crash":         `{"id": 4, "op": "break down"}`,
		"broken board":    body(t, request{ID: 4, Op: "adjudicate", Map: maptest.Load(t, maptest.Classical), Request: twoInOnePlace}),
	} {
		t.Run(name, func(t *testing.T) {
			replies := ask(t, line, good)
			if replies[0]["error"] == nil || replies[0]["result"] != nil {
				t.Errorf("the reply is %v", replies[0])
			}
			if replies[1]["id"] != 5.0 || replies[1]["error"] != nil {
				t.Errorf("the next reply is %v", replies[1])
			}
		})
	}
}

func TestEveryShippedMapIsPlayable(t *testing.T) {
	for _, name := range maptest.Names(t) {
		reply := ask(t, body(t, request{ID: 1, Op: "validate_map", Map: maptest.Load(t, name)}))[0]
		if reply["error"] != nil || len(reply["result"].(map[string]any)["problems"].([]any)) > 0 {
			t.Errorf("%s: %v", name, reply)
		}
	}
}

func TestValidateMapReportsProblems(t *testing.T) {
	spec := maptest.Load(t, maptest.Classical)
	spec.StartingUnits[0].Power = "ATLANTIS"
	problems := ask(t, body(t, request{ID: 1, Op: "validate_map", Map: spec}))[0]["result"].(map[string]any)["problems"].([]any)
	if len(problems) != 1 || problems[0].(map[string]any)["power"] != "ATLANTIS" {
		t.Errorf("problems are %v", problems)
	}
}
