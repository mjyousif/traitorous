// Package server answers the Python backend: one JSON request per line in, one JSON reply per
// line out. It keeps nothing between requests.
package server

import (
	"bufio"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"os"
	"runtime/debug"
	"time"

	"github.com/mjyousif/traitorous/godip-bridge/internal/board"
	"github.com/mjyousif/traitorous/godip-bridge/internal/turn"
)

// operations is what the backend can ask.
var operations = map[string]func(b *board.Board, r turn.Request) (any, error){
	"validate_map":  validateMap,
	"adjudicate":    func(b *board.Board, r turn.Request) (any, error) { return turn.Play(b, r) },
	"phase_options": func(b *board.Board, r turn.Request) (any, error) { return turn.OptionsFor(b, r) },
}

// answerLimit is far more time than any phase takes. The backend waits for the answer, so a
// program that is stuck has to end itself: the backend then sees that and starts another.
const answerLimit = 20 * time.Second

type request struct {
	ID  int64      `json:"id"`
	Op  string     `json:"op"`
	Map board.Spec `json:"map"`
	turn.Request
}

type reply struct {
	ID     int64  `json:"id"`
	Result any    `json:"result,omitempty"`
	Error  string `json:"error,omitempty"`
}

// Serve answers requests until there are no more.
func Serve(in io.Reader, out io.Writer) error {
	reader, replies := bufio.NewReader(in), json.NewEncoder(out)
	for {
		line, err := reader.ReadBytes('\n')
		if errors.Is(err, io.EOF) {
			return nil
		}
		if err != nil {
			return err
		}
		stuck := time.AfterFunc(answerLimit, func() {
			log.Print("no answer in time, giving up")
			os.Exit(1)
		})
		err = replies.Encode(answer(line))
		stuck.Stop()
		if err != nil {
			return err
		}
	}
}

func answer(line []byte) (r reply) {
	var asked request
	defer func() {
		if cause := recover(); cause != nil {
			log.Printf("%s failed: %v\n%s", asked.Op, cause, debug.Stack())
			r = reply{ID: asked.ID, Error: fmt.Sprint(cause)}
		}
	}()
	if err := json.Unmarshal(line, &asked); err != nil {
		return reply{ID: asked.ID, Error: err.Error()}
	}
	operation, ok := operations[asked.Op]
	if !ok {
		return reply{ID: asked.ID, Error: fmt.Sprintf("unknown request %q", asked.Op)}
	}
	result, err := operation(board.New(asked.Map), asked.Request)
	if err != nil {
		return reply{ID: asked.ID, Error: err.Error()}
	}
	return reply{ID: asked.ID, Result: result}
}

// validateMap lists every reason a map cannot be played.
func validateMap(b *board.Board, _ turn.Request) (any, error) {
	problems := b.Problems()
	report := map[string][]board.Problem{"problems": problems}
	if len(problems) == 0 {
		return report, turn.Rehearse(b)
	}
	return report, nil
}
