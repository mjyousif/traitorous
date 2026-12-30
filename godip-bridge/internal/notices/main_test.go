package main

import (
	"regexp"
	"strings"
	"testing"
)

func TestNoticesHoldTheLicenseOfEverythingInTheProgram(t *testing.T) {
	var out strings.Builder
	if err := write(&out, "../.."); err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{
		`\ngo1\.\d+.*\n=+\n\n--- LICENSE ---\nCopyright 2009 The Go Authors\.`,
		`\ngithub\.com/zond/godip v\S+\n=+\n\n--- LICENSE ---\n\s*GNU GENERAL PUBLIC LICENSE`,
	} {
		if !regexp.MustCompile(want).MatchString(out.String()) {
			t.Errorf("no match for %s in:\n%.2000s", want, out.String())
		}
	}
	if n := strings.Count(out.String(), "\ngithub.com/zond/godip v"); n != 1 {
		t.Errorf("godip is listed %d times", n)
	}
	if strings.Contains(out.String(), "traitorous/godip-bridge") {
		t.Error("the program's own module is listed")
	}
}
