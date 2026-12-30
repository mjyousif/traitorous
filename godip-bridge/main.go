// Command godip-bridge lets the Python backend play Diplomacy phases with godip.
//
// It reads requests from standard input and writes replies to standard output until its input
// ends. It opens no port and needs no files.
package main

import (
	"log"
	"os"
	"os/signal"

	"github.com/mjyousif/traitorous/godip-bridge/internal/server"
)

func main() {
	log.SetPrefix("godip-bridge: ")
	log.SetFlags(0)
	// Ctrl+C in a terminal reaches every program started from it. The backend decides when this
	// one ends, by closing its input.
	signal.Ignore(os.Interrupt)
	if err := server.Serve(os.Stdin, os.Stdout); err != nil {
		log.Fatal(err)
	}
}
