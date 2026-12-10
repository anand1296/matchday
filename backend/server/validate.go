package server

import (
	"math"
	"net/mail"
	"regexp"
	"strings"
	"time"

	"github.com/anand1296/matchday/catalog"
)

var (
	usernameRE = regexp.MustCompile(`^[a-z0-9_.-]{3,24}$`)
	phoneRE    = regexp.MustCompile(`^[+()\d\s.-]{6,20}$`)
	dateRE     = regexp.MustCompile(`^\d{4}-\d{2}-\d{2}$`)
)

func normaliseUsername(raw string) string {
	return strings.TrimPrefix(strings.ToLower(strings.TrimSpace(raw)), "@")
}

// identity is what we know about a person: the minimum needed to tell people apart.
type identity struct {
	Name     string
	Username string
	DOB      string
	Email    *string
	Phone    *string
}

type identityInput struct {
	Name     string  `json:"name"`
	Username string  `json:"username"`
	DOB      string  `json:"dob"`
	Email    *string `json:"email"`
	Phone    *string `json:"phone"`
}

func dobProblem(dob string, now time.Time) string {
	if !dateRE.MatchString(dob) {
		return "Enter your date of birth."
	}
	d, err := time.Parse("2006-01-02", dob)
	if err != nil {
		return "That date doesn't exist."
	}
	if d.Year() < 1900 {
		return "Check the year of your date of birth."
	}
	if d.After(now) {
		return "Your date of birth can't be in the future."
	}
	return ""
}

func blankToNil(s *string) *string {
	if s == nil {
		return nil
	}
	t := strings.TrimSpace(*s)
	if t == "" {
		return nil
	}
	return &t
}

func validateIdentity(in identityInput, now time.Time) (identity, *apiError) {
	name := strings.TrimSpace(in.Name)
	if name == "" || len([]rune(name)) > 60 {
		return identity{}, invalid("Enter your name (up to 60 characters).")
	}
	username := normaliseUsername(in.Username)
	if !usernameRE.MatchString(username) {
		return identity{}, invalid("Usernames are 3-24 letters, numbers, dots, dashes or underscores.")
	}
	if msg := dobProblem(in.DOB, now); msg != "" {
		return identity{}, invalid(msg)
	}
	email, phone := blankToNil(in.Email), blankToNil(in.Phone)
	if email != nil {
		if addr, err := mail.ParseAddress(*email); err != nil || addr.Address != *email || len(*email) > 120 {
			return identity{}, invalid("That email doesn't look right.")
		}
	}
	if phone != nil && !phoneRE.MatchString(*phone) {
		return identity{}, invalid("That phone number doesn't look right.")
	}
	return identity{Name: name, Username: username, DOB: in.DOB, Email: email, Phone: phone}, nil
}

// sportRating is one person's self-rating for one sport.
type sportRating struct {
	SportID        string         `json:"sportId"`
	Rating         float64        `json:"rating"`
	Specialization *string        `json:"specialization,omitempty"`
	Skills         map[string]int `json:"skills,omitempty"`
}

func ratingOK(n float64) bool { return n == math.Trunc(n) && n >= 1 && n <= 10 }

// validateRatings checks every entry against the sport it names and fills in the overall rating
// for multi-skill sports (the average of their skills, one decimal), like the web app does.
func validateRatings(in []sportRating, sports map[string]catalog.Sport) ([]sportRating, *apiError) {
	seen := map[string]bool{}
	out := make([]sportRating, 0, len(in))
	for _, entry := range in {
		sport, ok := sports[entry.SportID]
		if !ok {
			return nil, invalid("Unknown sport \"" + entry.SportID + "\".")
		}
		if seen[entry.SportID] {
			return nil, invalid(sport.Name + " is listed twice.")
		}
		seen[entry.SportID] = true
		if len(sport.Skills) > 0 {
			total := 0.0
			for _, skill := range sport.Skills {
				v, ok := entry.Skills[skill.ID]
				if !ok || !ratingOK(float64(v)) {
					return nil, invalid(sport.Name + ": rate your " + strings.ToLower(skill.Name) + " from 1 to 10.")
				}
				total += float64(v)
			}
			if len(sport.Specializations) > 0 {
				found := false
				for _, s := range sport.Specializations {
					if entry.Specialization != nil && s.ID == *entry.Specialization {
						found = true
					}
				}
				if !found {
					return nil, invalid(sport.Name + ": choose a specialization.")
				}
			}
			entry.Rating = math.Round(total/float64(len(sport.Skills))*10) / 10
		} else if !ratingOK(entry.Rating) {
			return nil, invalid(sport.Name + ": rate yourself from 1 to 10.")
		}
		out = append(out, entry)
	}
	return out, nil
}

// tournamentConfig is the slice of the engine's configuration the server reads.
type tournamentConfig struct {
	Kind     string `json:"kind"`
	Format   string `json:"format"`
	TeamSize int    `json:"teamSize"`
}

func contains(list []string, v string) bool {
	for _, x := range list {
		if x == v {
			return true
		}
	}
	return false
}

func validateTournamentConfig(cfg tournamentConfig, sport catalog.Sport) *apiError {
	if !contains(sport.ParticipantKind, cfg.Kind) {
		return invalid("That game can't be played as " + cfg.Kind + ".")
	}
	if !contains(sport.Formats, cfg.Format) {
		return invalid("That game doesn't support the " + cfg.Format + " format.")
	}
	if cfg.Kind == "team" && sport.TeamSize.Max > 0 && (cfg.TeamSize < 2 || cfg.TeamSize > sport.TeamSize.Max) {
		return invalid("That team size isn't allowed for this game.")
	}
	return nil
}

func validateMax(max *int) *apiError {
	if max != nil && (*max < 2 || *max > 256) {
		return invalid("The participant limit must be between 2 and 256.")
	}
	return nil
}

func cleanText(s string, limit int) string {
	r := []rune(strings.TrimSpace(s))
	if len(r) > limit {
		r = r[:limit]
	}
	return string(r)
}

// passwordProblem is the rule for new passwords: long enough to resist guessing, and not the username.
func passwordProblem(password, username string) string {
	n := len([]rune(password))
	switch {
	case n < 8:
		return "Choose a password of at least 8 characters."
	case n > 128:
		return "Passwords can be up to 128 characters."
	case strings.EqualFold(password, username):
		return "Your password can't be your username."
	}
	return ""
}

// maxEventLength bounds how long one tournament can run.
const maxEventLength = 31 * 24 * time.Hour

// scheduleProblem checks when a tournament is played against its registration deadline. Both times
// are optional; an end needs a start, comes after it and within a month; registration must close by
// the start (only while registration is open, since a late start can't reopen it).
func scheduleProblem(startsAt, endsAt *time.Time, deadline time.Time, registrationOpen bool) *apiError {
	if endsAt != nil && startsAt == nil {
		return invalid("Add a start time before an end time.")
	}
	if startsAt != nil && endsAt != nil {
		if !endsAt.After(*startsAt) {
			return invalid("The tournament must end after it starts.")
		}
		if endsAt.Sub(*startsAt) > maxEventLength {
			return invalid("A tournament can run for up to 31 days.")
		}
	}
	if registrationOpen && startsAt != nil && deadline.After(*startsAt) {
		return invalid("Registration must close by the time the tournament starts.")
	}
	return nil
}
