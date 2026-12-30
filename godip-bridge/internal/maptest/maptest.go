// Package maptest gives tests the maps this app ships, and godip's names for places on them.
package maptest

import (
	"encoding/json"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	"github.com/zond/godip"

	"github.com/mjyousif/traitorous/godip-bridge/internal/board"
)

// Classical is the map godip's own classical variant and the official test cases are played on.
const Classical = "europe_1901"

// Names lists every map in the repository's maps folder.
func Names(t testing.TB) []string {
	t.Helper()
	files, err := filepath.Glob(nodesFile("*"))
	if err != nil || len(files) == 0 {
		t.Fatalf("no maps found: %v", err)
	}
	names := []string{}
	for _, file := range files {
		names = append(names, filepath.Base(filepath.Dir(file)))
	}
	return names
}

// Load reads a map's nodes.json.
func Load(t testing.TB, name string) board.Spec {
	t.Helper()
	text, err := os.ReadFile(nodesFile(name))
	if err != nil {
		t.Fatal(err)
	}
	var spec board.Spec
	if err := json.Unmarshal(text, &spec); err != nil {
		t.Fatal(err)
	}
	return spec
}

func nodesFile(name string) string {
	_, here, _, _ := runtime.Caller(0)
	return filepath.Join(filepath.Dir(here), "../../../maps", name, "nodes.json")
}

// FromGodip is this app's name for a place on godip's classical map.
func FromGodip(node godip.Province) godip.Province {
	province, coast := board.Name(node)
	renamed := map[string]string{"gol": "LYO", "mid": "MAO", "nat": "NAO", "nrg": "NWG"}
	if name, ok := renamed[province]; ok {
		province = name
	}
	return godip.Province(strings.ToUpper(province)).Join(godip.Province(strings.ToUpper(coast)))
}
