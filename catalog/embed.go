// Package catalog embeds the sports catalog shared with the web app, so the server and the
// browser agree on rating skills, specializations and the built-in game ids.
package catalog

import (
	_ "embed"
	"encoding/json"
	"fmt"
)

//go:embed sports.json
var raw []byte

// Skill is one rated skill of a sport (cricket: batting, bowling).
type Skill struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

// Sport holds the parts of a sport definition the server cares about. The full definition is
// stored and returned verbatim for custom sports; the browser owns the rest.
type Sport struct {
	ID              string   `json:"id"`
	Name            string   `json:"name"`
	ParticipantKind []string `json:"participantKinds"`
	TeamSize        struct {
		Min     int `json:"min"`
		Max     int `json:"max"`
		Default int `json:"default"`
	} `json:"teamSize"`
	Formats         []string `json:"formats"`
	Skills          []Skill  `json:"skills"`
	Specializations []struct {
		ID string `json:"id"`
	} `json:"specializations"`
}

// Builtin returns the sports that ship with Matchday.
func Builtin() ([]Sport, error) {
	var sports []Sport
	if err := json.Unmarshal(raw, &sports); err != nil {
		return nil, fmt.Errorf("catalog: parse sports.json: %w", err)
	}
	return sports, nil
}

// ParseSport reads the server-relevant parts of a (custom) sport definition.
func ParseSport(def []byte) (Sport, error) {
	var s Sport
	if err := json.Unmarshal(def, &s); err != nil {
		return Sport{}, fmt.Errorf("catalog: parse sport: %w", err)
	}
	return s, nil
}
