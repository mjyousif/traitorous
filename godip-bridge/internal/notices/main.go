// Command notices prints the license texts of the code compiled into godip-bridge: Go itself and
// every module. The Docker image serves them at /third-party-notices/godip-bridge.txt.
//
// Run it from the top of the module, with `go run ./internal/notices`. Which licenses are allowed
// is checked separately, by scripts/check_licenses.py in CI.
package main

import (
	"fmt"
	"io"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
)

const header = `Third-party notices: Go code in godip-bridge, the Traitorous rules engine

Traitorous is licensed under the GNU Affero General Public License v3.0; its source
and ATTRIBUTION.md are at https://github.com/mjyousif/traitorous. The code below is
distributed with it under its own licenses, reproduced here as they require.

`

var licenseFile = regexp.MustCompile(`(?i)^(licen[cs]e|copying|notice|copyright|patents)`)

func main() {
	if err := write(os.Stdout, "."); err != nil {
		log.Fatal(err)
	}
}

// write prints the notices of the program at `path`, a package of this module.
func write(out io.Writer, path string) error {
	goroot, err := lines("env", "GOVERSION", "GOROOT")
	if err != nil {
		return err
	}
	// Standard packages have no module, and the program's own module needs no notice here.
	modules, err := lines("list", "-deps", "-f",
		"{{with .Module}}{{if not .Main}}{{.Path}} {{.Version}}\n{{.Dir}}{{end}}{{end}}", path)
	if err != nil {
		return err
	}
	if _, err := io.WriteString(out, header); err != nil {
		return err
	}
	written := map[string]bool{}
	for pair := range slices.Chunk(append(goroot, modules...), 2) {
		name, dir := pair[0], pair[1]
		if written[name] {
			continue
		}
		written[name] = true
		if err := writeOne(out, name, dir); err != nil {
			return err
		}
	}
	return nil
}

func writeOne(out io.Writer, name, dir string) error {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return err
	}
	rule := strings.Repeat("=", 78)
	fmt.Fprintf(out, "%s\n%s\n%s\n", rule, name, rule)
	found := false
	for _, entry := range entries {
		if entry.IsDir() || !licenseFile.MatchString(entry.Name()) {
			continue
		}
		text, err := os.ReadFile(filepath.Join(dir, entry.Name()))
		if err != nil {
			return err
		}
		found = true
		fmt.Fprintf(out, "\n--- %s ---\n%s\n\n", entry.Name(), strings.TrimSpace(string(text)))
	}
	if !found {
		return fmt.Errorf("%s has no license file in %s", name, dir)
	}
	return nil
}

func lines(goArgs ...string) ([]string, error) {
	command := exec.Command("go", goArgs...)
	command.Stderr = os.Stderr
	output, err := command.Output()
	if err != nil {
		return nil, fmt.Errorf("go %s: %w", goArgs[0], err)
	}
	return strings.FieldsFunc(string(output), func(r rune) bool { return r == '\n' || r == '\r' }), nil
}
