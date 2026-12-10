package server

import (
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"strings"
	"time"

	"github.com/anand1296/matchday/backend/auth"
	"github.com/anand1296/matchday/backend/store"
	"github.com/anand1296/matchday/catalog"
)

// tournamentView is the document plus what the viewer may do with it.
type tournamentView struct {
	*store.Tournament
	OwnerName string `json:"ownerName"`
	Viewer    struct {
		IsAdmin  bool    `json:"isAdmin"`
		IsOwner  bool    `json:"isOwner"`
		PlayerID *string `json:"playerId"`
	} `json:"viewer"`
}

func isAdmin(t *store.Tournament, user *store.User) bool {
	if user == nil {
		return false
	}
	for _, a := range t.Admins {
		if a.UserID == user.ID {
			return true
		}
	}
	return false
}

func viewFor(t *store.Tournament, user *store.User) tournamentView {
	v := tournamentView{Tournament: t, OwnerName: t.OwnerName}
	if user == nil {
		return v
	}
	v.Viewer.IsAdmin = isAdmin(t, user)
	v.Viewer.IsOwner = t.OwnerID == user.ID
	for _, p := range t.Players {
		if p.UserID != nil && *p.UserID == user.ID {
			id := p.ID
			v.Viewer.PlayerID = &id
		}
	}
	return v
}

// mutate runs fn on a locked, freshly loaded tournament inside a transaction. fn returns nil to
// commit (the revision is bumped here) or an error to roll back. The viewer sees the result.
func (s *Server) mutate(r *http.Request, id string, needAdmin bool, fn func(tx store.DBTX, t *store.Tournament, user *store.User) error) (tournamentView, error) {
	user := userFrom(r.Context())
	var out *store.Tournament
	err := s.store.InTx(r.Context(), func(tx store.DBTX) error {
		t, err := store.LoadTournament(r.Context(), tx, id, true)
		if err != nil {
			return err
		}
		if needAdmin {
			if user == nil {
				return errSignedOut
			}
			if !isAdmin(t, user) {
				return errForbidden
			}
		}
		if err := fn(tx, t, user); err != nil {
			return err
		}
		if _, err := store.BumpRevision(r.Context(), tx, id); err != nil {
			return err
		}
		out, err = store.LoadTournament(r.Context(), tx, id, false)
		return err
	})
	if err != nil {
		return tournamentView{}, err
	}
	return viewFor(out, user), nil
}

func (s *Server) listTournaments(w http.ResponseWriter, r *http.Request) error {
	list, err := store.ListTournaments(r.Context(), s.store.DB())
	if err != nil {
		return err
	}
	writeJSON(w, http.StatusOK, list)
	return nil
}

func (s *Server) getTournament(w http.ResponseWriter, r *http.Request) error {
	t, err := store.LoadTournament(r.Context(), s.store.DB(), r.PathValue("id"), false)
	if err != nil {
		return err
	}
	writeJSON(w, http.StatusOK, viewFor(t, userFrom(r.Context())))
	return nil
}

type createTournamentInput struct {
	Name                 string          `json:"name"`
	SportID              string          `json:"sportId"`
	Description          string          `json:"description"`
	Config               json.RawMessage `json:"config"`
	RegistrationDeadline time.Time       `json:"registrationDeadline"`
	MaxEntries           *int            `json:"maxEntries"`
	StartsAt             *time.Time      `json:"startsAt"`
	EndsAt               *time.Time      `json:"endsAt"`
	Venue                string          `json:"venue"`
}

func (s *Server) createTournament(w http.ResponseWriter, r *http.Request) error {
	user, err := requireUser(r)
	if err != nil {
		return err
	}
	if !store.CanCreateTournaments(user.Role) {
		return newErr(http.StatusForbidden, "forbidden", "Only admins can create tournaments. You can join and follow any tournament.")
	}
	var in createTournamentInput
	if err := decode(w, r, smallBody, &in); err != nil {
		return err
	}
	sports, err := s.allSports(r.Context(), s.store.DB())
	if err != nil {
		return err
	}
	sport, ok := sports[in.SportID]
	if !ok {
		return invalid("Pick a sport.")
	}
	name := cleanText(in.Name, 80)
	if name == "" {
		return invalid("Give the tournament a name (up to 80 characters).")
	}
	if in.RegistrationDeadline.IsZero() {
		return invalid("Choose a registration deadline.")
	}
	if !in.RegistrationDeadline.After(s.now()) {
		return invalid("The registration deadline must be in the future.")
	}
	var cfg tournamentConfig
	if err := json.Unmarshal(in.Config, &cfg); err != nil {
		return invalid("The tournament settings aren't valid.")
	}
	if aerr := validateTournamentConfig(cfg, sport); aerr != nil {
		return aerr
	}
	if aerr := validateMax(in.MaxEntries); aerr != nil {
		return aerr
	}
	if aerr := scheduleProblem(in.StartsAt, in.EndsAt, in.RegistrationDeadline, true); aerr != nil {
		return aerr
	}
	t := &store.Tournament{
		StartsAt: utcPtr(in.StartsAt), EndsAt: utcPtr(in.EndsAt), Venue: cleanText(in.Venue, 120),
		ID: auth.ID("", 6), Name: name, SportID: in.SportID, OwnerID: user.ID, Config: in.Config,
		RegistrationDeadline: in.RegistrationDeadline.UTC(), MaxEntries: in.MaxEntries,
		Description: cleanText(in.Description, 500), CreatedAt: s.now().UTC(),
	}
	if err := store.InsertTournament(r.Context(), s.store.DB(), t); err != nil {
		return err
	}
	full, err := store.LoadTournament(r.Context(), s.store.DB(), t.ID, false)
	if err != nil {
		return err
	}
	writeJSON(w, http.StatusCreated, viewFor(full, user))
	return nil
}

func (s *Server) updateTournament(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Name                 *string         `json:"name"`
		Description          *string         `json:"description"`
		RegistrationDeadline *time.Time      `json:"registrationDeadline"`
		MaxEntries           json.RawMessage `json:"maxEntries"`
		// Absent: unchanged. null: cleared.
		StartsAt json.RawMessage `json:"startsAt"`
		EndsAt   json.RawMessage `json:"endsAt"`
		Venue    *string         `json:"venue"`
	}
	if err := decode(w, r, smallBody, &in); err != nil {
		return err
	}
	patch := store.TournamentPatch{Deadline: in.RegistrationDeadline}
	if in.Name != nil {
		name := cleanText(*in.Name, 80)
		if name == "" {
			return invalid("Give the tournament a name (up to 80 characters).")
		}
		patch.Name = &name
	}
	if in.Description != nil {
		d := cleanText(*in.Description, 500)
		patch.Description = &d
	}
	if len(in.MaxEntries) > 0 {
		if string(in.MaxEntries) == "null" {
			patch.ClearMax = true
		} else {
			var n int
			if err := json.Unmarshal(in.MaxEntries, &n); err != nil {
				return invalid("The participant limit must be between 2 and 256.")
			}
			if aerr := validateMax(&n); aerr != nil {
				return aerr
			}
			patch.MaxEntries = &n
		}
	}
	var aerr *apiError
	if patch.SetStarts, patch.StartsAt, aerr = optionalTime(in.StartsAt, "start time"); aerr != nil {
		return aerr
	}
	if patch.SetEnds, patch.EndsAt, aerr = optionalTime(in.EndsAt, "end time"); aerr != nil {
		return aerr
	}
	if in.Venue != nil {
		v := cleanText(*in.Venue, 120)
		patch.Venue = &v
	}
	view, err := s.mutate(r, r.PathValue("id"), true, func(tx store.DBTX, t *store.Tournament, _ *store.User) error {
		// Check the schedule as it will be after the patch.
		starts, ends, deadline := t.StartsAt, t.EndsAt, t.RegistrationDeadline
		if patch.SetStarts {
			starts = patch.StartsAt
		}
		if patch.SetEnds {
			ends = patch.EndsAt
		}
		if patch.Deadline != nil {
			deadline = *patch.Deadline
		}
		if aerr := scheduleProblem(starts, ends, deadline, t.Status == "registration"); aerr != nil {
			return aerr
		}
		return store.UpdateTournament(r.Context(), tx, t.ID, patch)
	})
	if err != nil {
		return err
	}
	writeJSON(w, http.StatusOK, view)
	return nil
}

func (s *Server) deleteTournament(w http.ResponseWriter, r *http.Request) error {
	user, err := requireUser(r)
	if err != nil {
		return err
	}
	err = s.store.InTx(r.Context(), func(tx store.DBTX) error {
		t, err := store.LoadTournament(r.Context(), tx, r.PathValue("id"), true)
		if err != nil {
			return err
		}
		if t.OwnerID != user.ID {
			return newErr(http.StatusForbidden, "forbidden", "Only the creator can delete a tournament.")
		}
		return store.DeleteTournament(r.Context(), tx, t.ID)
	})
	if err != nil {
		return err
	}
	writeNoContent(w)
	return nil
}

func (s *Server) addAdmin(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Username string `json:"username"`
	}
	if err := decode(w, r, smallBody, &in); err != nil {
		return err
	}
	view, err := s.mutate(r, r.PathValue("id"), true, func(tx store.DBTX, t *store.Tournament, _ *store.User) error {
		target, err := store.UserByUsername(r.Context(), tx, normaliseUsername(in.Username))
		if err != nil {
			return newErr(http.StatusNotFound, "not_found", "No one has that username yet.")
		}
		return store.AddAdmin(r.Context(), tx, t.ID, target.ID)
	})
	if err != nil {
		return err
	}
	writeJSON(w, http.StatusOK, view)
	return nil
}

func (s *Server) removeAdmin(w http.ResponseWriter, r *http.Request) error {
	target := r.PathValue("userId")
	view, err := s.mutate(r, r.PathValue("id"), true, func(tx store.DBTX, t *store.Tournament, user *store.User) error {
		if target == t.OwnerID {
			return invalid("The creator always stays an organiser.")
		}
		if target != user.ID && t.OwnerID != user.ID {
			return newErr(http.StatusForbidden, "forbidden", "Only the creator can remove other organisers.")
		}
		return store.RemoveAdmin(r.Context(), tx, t.ID, target)
	})
	if err != nil {
		return err
	}
	writeJSON(w, http.StatusOK, view)
	return nil
}

func registrationOpen(t *store.Tournament, now time.Time) bool {
	return t.Status == "registration" && t.RegistrationDeadline.After(now)
}

func playerCapacity(cfg tournamentConfig) int {
	if cfg.Kind == "double" {
		return 2
	}
	if cfg.TeamSize > 0 {
		return cfg.TeamSize
	}
	return 1
}

func (s *Server) join(w http.ResponseWriter, r *http.Request) error {
	if _, err := requireUser(r); err != nil {
		return err
	}
	var in struct {
		EntryID      string `json:"entryId"`
		NewEntryName string `json:"newEntryName"`
	}
	if err := decode(w, r, smallBody, &in); err != nil {
		return err
	}
	view, err := s.mutate(r, r.PathValue("id"), false, func(tx store.DBTX, t *store.Tournament, user *store.User) error {
		now := s.now()
		if !registrationOpen(t, now) {
			return newErr(http.StatusConflict, "closed", "Registration is closed for this tournament.")
		}
		for _, p := range t.Players {
			if p.UserID != nil && *p.UserID == user.ID {
				return newErr(http.StatusConflict, "conflict", "You've already joined.")
			}
		}
		var cfg tournamentConfig
		if err := json.Unmarshal(t.Config, &cfg); err != nil {
			return err
		}
		player := store.Player{
			ID: auth.ID("p", 8), UserID: &user.ID, Username: &user.Username, Name: user.Name, JoinedAt: now.UTC(),
		}
		player.Rating, player.Specialization, player.Skills = userProfileFor(user, t.SportID)
		full := func() error {
			if t.MaxEntries != nil && len(t.Entries) >= *t.MaxEntries {
				return newErr(http.StatusConflict, "full", "This tournament is full.")
			}
			return nil
		}
		entries := t.Entries
		switch {
		case cfg.Kind == "single":
			if err := full(); err != nil {
				return err
			}
			entries = append(entries, store.Entry{ID: auth.ID("e", 8), Name: user.Name, PlayerIDs: []string{player.ID}})
		case in.EntryID != "":
			found := false
			for i := range entries {
				if entries[i].ID != in.EntryID {
					continue
				}
				found = true
				if len(entries[i].PlayerIDs) >= playerCapacity(cfg) {
					return newErr(http.StatusConflict, "full", entries[i].Name+" is full.")
				}
				entries[i].PlayerIDs = append(entries[i].PlayerIDs, player.ID)
				if cfg.Kind == "double" {
					entries[i].Name += " / " + player.Name
				}
			}
			if !found {
				return newErr(http.StatusNotFound, "not_found", "That team doesn't exist.")
			}
		case strings.TrimSpace(in.NewEntryName) != "":
			if err := full(); err != nil {
				return err
			}
			name := cleanText(in.NewEntryName, 40)
			for _, e := range entries {
				if strings.EqualFold(e.Name, name) {
					return newErr(http.StatusConflict, "conflict", "That name is already taken.")
				}
			}
			entries = append(entries, store.Entry{ID: auth.ID("e", 8), Name: name, PlayerIDs: []string{player.ID}})
		}
		return store.ReplaceRoster(r.Context(), tx, t.ID, append(t.Players, player), entries)
	})
	if err != nil {
		return err
	}
	writeJSON(w, http.StatusOK, view)
	return nil
}

// userProfileFor reads a user's overall rating, role and per-skill ratings for a sport from their
// profile. Each is nil when they haven't rated themselves for it.
func userProfileFor(user *store.User, sportID string) (rating *float64, specialization *string, skills map[string]int) {
	var ratings []sportRating
	if err := json.Unmarshal(user.Sports, &ratings); err != nil {
		return nil, nil, nil
	}
	for _, r := range ratings {
		if r.SportID == sportID {
			v := r.Rating
			return &v, r.Specialization, r.Skills
		}
	}
	return nil, nil, nil
}

// cleanPlayerProfile checks a roster player's role and skill ratings against the sport, and derives
// the overall rating from the skills when there are any.
func cleanPlayerProfile(p *store.Player, sport catalog.Sport) *apiError {
	if p.Specialization != nil {
		ok := false
		for _, sp := range sport.Specializations {
			if sp.ID == *p.Specialization {
				ok = true
			}
		}
		if !ok {
			return invalid(p.Name + " has a role " + sport.Name + " doesn't have.")
		}
	}
	if len(p.Skills) == 0 {
		p.Skills = nil
		return nil
	}
	if len(sport.Skills) == 0 {
		return invalid(sport.Name + " has no separate skill ratings.")
	}
	total := 0
	for _, skill := range sport.Skills {
		v, ok := p.Skills[skill.ID]
		if !ok || v < 1 || v > 10 {
			return invalid(p.Name + ": rate " + strings.ToLower(skill.Name) + " from 1 to 10.")
		}
		total += v
	}
	if len(p.Skills) != len(sport.Skills) {
		return invalid(p.Name + " has a skill " + sport.Name + " doesn't have.")
	}
	overall := math.Round(float64(total)/float64(len(sport.Skills))*10) / 10
	p.Rating = &overall
	return nil
}

// candidate is a registered person an organiser can add to a tournament.
type candidate struct {
	ID             string         `json:"id"`
	Name           string         `json:"name"`
	Username       string         `json:"username"`
	Rating         *float64       `json:"rating"`
	Specialization *string        `json:"specialization"`
	Skills         map[string]int `json:"skills"`
}

// candidates lists registered people matching ?q= who aren't in the tournament yet. Organisers only.
func (s *Server) candidates(w http.ResponseWriter, r *http.Request) error {
	user, err := requireUser(r)
	if err != nil {
		return err
	}
	t, err := store.LoadTournament(r.Context(), s.store.DB(), r.PathValue("id"), false)
	if err != nil {
		return err
	}
	if !isAdmin(t, user) {
		return errForbidden
	}
	query := strings.TrimPrefix(strings.TrimSpace(r.URL.Query().Get("q")), "@")
	if len([]rune(query)) > 40 {
		return invalid("Search for up to 40 characters.")
	}
	in := map[string]bool{}
	for _, p := range t.Players {
		if p.UserID != nil {
			in[*p.UserID] = true
		}
	}
	users, err := store.SearchUsers(r.Context(), s.store.DB(), query, 20+len(in))
	if err != nil {
		return err
	}
	out := []candidate{}
	for i := range users {
		u := &users[i]
		if in[u.ID] || len(out) == 20 {
			continue
		}
		c := candidate{ID: u.ID, Name: u.Name, Username: u.Username}
		c.Rating, c.Specialization, c.Skills = userProfileFor(u, t.SportID)
		out = append(out, c)
	}
	writeJSON(w, http.StatusOK, out)
	return nil
}

// addPlayers adds registered people to the roster, linked to their accounts and carrying their
// ratings for the sport. Organisers only, until the draw. People already in are skipped.
func (s *Server) addPlayers(w http.ResponseWriter, r *http.Request) error {
	if _, err := requireUser(r); err != nil {
		return err
	}
	var in struct {
		UserIDs []string `json:"userIds"`
	}
	if err := decode(w, r, smallBody, &in); err != nil {
		return err
	}
	if len(in.UserIDs) == 0 || len(in.UserIDs) > 100 {
		return invalid("Choose between 1 and 100 people.")
	}
	view, err := s.mutate(r, r.PathValue("id"), true, func(tx store.DBTX, t *store.Tournament, _ *store.User) error {
		if t.Status != "registration" {
			return newErr(http.StatusConflict, "locked", "The draw has been made; the roster is locked.")
		}
		var cfg tournamentConfig
		if err := json.Unmarshal(t.Config, &cfg); err != nil {
			return err
		}
		already := map[string]bool{}
		for _, p := range t.Players {
			if p.UserID != nil {
				already[*p.UserID] = true
			}
		}
		players, entries := t.Players, t.Entries
		now := s.now().UTC()
		for _, id := range in.UserIDs {
			if already[id] {
				continue
			}
			already[id] = true
			u, err := store.UserByID(r.Context(), tx, id)
			if err == store.ErrNotFound {
				return newErr(http.StatusNotFound, "not_found", "One of those people no longer has an account.")
			}
			if err != nil {
				return err
			}
			p := store.Player{ID: auth.ID("p", 8), UserID: &u.ID, Username: &u.Username, Name: u.Name, JoinedAt: now}
			p.Rating, p.Specialization, p.Skills = userProfileFor(u, t.SportID)
			players = append(players, p)
			if cfg.Kind == "single" {
				entries = append(entries, store.Entry{ID: auth.ID("e", 8), Name: u.Name, PlayerIDs: []string{p.ID}})
			}
		}
		if len(players) > maxPlayers {
			return invalid("That roster is too large.")
		}
		if t.MaxEntries != nil && len(entries) > *t.MaxEntries {
			left := *t.MaxEntries - len(t.Entries)
			return newErr(http.StatusConflict, "full", fmt.Sprintf("Only %d more can join this tournament.", max(left, 0)))
		}
		return store.ReplaceRoster(r.Context(), tx, t.ID, players, entries)
	})
	if err != nil {
		return err
	}
	writeJSON(w, http.StatusOK, view)
	return nil
}

func (s *Server) withdraw(w http.ResponseWriter, r *http.Request) error {
	if _, err := requireUser(r); err != nil {
		return err
	}
	view, err := s.mutate(r, r.PathValue("id"), false, func(tx store.DBTX, t *store.Tournament, user *store.User) error {
		var mine *store.Player
		for i := range t.Players {
			if t.Players[i].UserID != nil && *t.Players[i].UserID == user.ID {
				mine = &t.Players[i]
			}
		}
		if mine == nil {
			return newErr(http.StatusNotFound, "not_found", "You haven't joined this tournament.")
		}
		if !registrationOpen(t, s.now()) {
			return newErr(http.StatusConflict, "closed", "Registration has closed. Ask an organiser to remove you.")
		}
		var cfg tournamentConfig
		if err := json.Unmarshal(t.Config, &cfg); err != nil {
			return err
		}
		players, entries := removePlayer(cfg, t.Players, t.Entries, mine.ID)
		return store.ReplaceRoster(r.Context(), tx, t.ID, players, entries)
	})
	if err != nil {
		return err
	}
	writeJSON(w, http.StatusOK, view)
	return nil
}

// removePlayer drops a player everywhere. Empty entries vanish; a pair's name follows its players.
func removePlayer(cfg tournamentConfig, players []store.Player, entries []store.Entry, id string) ([]store.Player, []store.Entry) {
	names := map[string]string{}
	keep := make([]store.Player, 0, len(players))
	for _, p := range players {
		if p.ID != id {
			keep = append(keep, p)
			names[p.ID] = p.Name
		}
	}
	out := make([]store.Entry, 0, len(entries))
	for _, e := range entries {
		ids := make([]string, 0, len(e.PlayerIDs))
		for _, pid := range e.PlayerIDs {
			if pid != id {
				ids = append(ids, pid)
			}
		}
		if len(ids) == 0 {
			continue
		}
		e.PlayerIDs = ids
		if cfg.Kind != "team" {
			parts := make([]string, 0, len(ids))
			for _, pid := range ids {
				parts = append(parts, names[pid])
			}
			e.Name = strings.Join(parts, " / ")
		}
		out = append(out, e)
	}
	return keep, out
}

// ----------------------------------------------------------------- organiser

const maxPlayers = 512

func (s *Server) saveRoster(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Players []store.Player `json:"players"`
		Entries []store.Entry  `json:"entries"`
	}
	if err := decode(w, r, bigBody, &in); err != nil {
		return err
	}
	if len(in.Players) > maxPlayers || len(in.Entries) > maxPlayers {
		return invalid("That roster is too large.")
	}
	view, err := s.mutate(r, r.PathValue("id"), true, func(tx store.DBTX, t *store.Tournament, user *store.User) error {
		if t.Status != "registration" {
			return newErr(http.StatusConflict, "locked", "The draw has been made; the roster is locked.")
		}
		sports, err := s.allSports(r.Context(), tx)
		if err != nil {
			return err
		}
		sport := sports[t.SportID]
		known := map[string]bool{}
		for i := range in.Players {
			p := &in.Players[i]
			p.Name = cleanText(p.Name, 60)
			if p.ID == "" || p.Name == "" {
				return invalid("Every player needs an id and a name.")
			}
			if known[p.ID] {
				return invalid("Duplicate player ids.")
			}
			known[p.ID] = true
			if p.Rating != nil && (*p.Rating < 1 || *p.Rating > 10) {
				return invalid("Ratings are between 1 and 10.")
			}
			if aerr := cleanPlayerProfile(p, sport); aerr != nil {
				return aerr
			}
			if p.JoinedAt.IsZero() {
				p.JoinedAt = s.now().UTC()
			}
		}
		placed := map[string]bool{}
		for i := range in.Entries {
			e := &in.Entries[i]
			e.Name = cleanText(e.Name, 80)
			if e.ID == "" || e.Name == "" {
				return invalid("Every team needs an id and a name.")
			}
			for _, pid := range e.PlayerIDs {
				if !known[pid] {
					return invalid(e.Name + " refers to an unknown player.")
				}
				if placed[pid] {
					return invalid("A player can only be in one team.")
				}
				placed[pid] = true
			}
		}
		// Guests belong to the organiser; accounts keep their own identity, so a roster edit can't
		// attach a stranger's user id to a player or turn a guest into someone's account.
		existing := map[string]store.Player{}
		for _, p := range t.Players {
			existing[p.ID] = p
		}
		for i := range in.Players {
			p := &in.Players[i]
			if old, ok := existing[p.ID]; ok {
				p.UserID, p.Username = old.UserID, old.Username
			} else {
				p.UserID, p.Username = nil, nil
			}
		}
		return store.ReplaceRoster(r.Context(), tx, t.ID, in.Players, in.Entries)
	})
	if err != nil {
		return err
	}
	writeJSON(w, http.StatusOK, view)
	return nil
}

func (s *Server) startDraw(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Entries []store.Entry     `json:"entries"`
		Matches []json.RawMessage `json:"matches"`
		Config  json.RawMessage   `json:"config"`
	}
	if err := decode(w, r, bigBody, &in); err != nil {
		return err
	}
	if len(in.Entries) < 2 || len(in.Matches) == 0 {
		return invalid("At least 2 participants are needed.")
	}
	if err := checkMatches(in.Matches); err != nil {
		return err
	}
	view, err := s.mutate(r, r.PathValue("id"), true, func(tx store.DBTX, t *store.Tournament, _ *store.User) error {
		if t.Status != "registration" {
			return newErr(http.StatusConflict, "locked", "The draw has already been made.")
		}
		if len(in.Config) > 0 && string(in.Config) != "null" {
			var cfg tournamentConfig
			if err := json.Unmarshal(in.Config, &cfg); err != nil {
				return invalid("The tournament settings aren't valid.")
			}
			sports, err := s.allSports(r.Context(), tx)
			if err != nil {
				return err
			}
			if aerr := validateTournamentConfig(cfg, sports[t.SportID]); aerr != nil {
				return aerr
			}
			if err := store.SetConfig(r.Context(), tx, t.ID, in.Config); err != nil {
				return err
			}
		}
		if err := store.ReplaceDraw(r.Context(), tx, t.ID, in.Entries, in.Matches); err != nil {
			return err
		}
		return store.SetStatus(r.Context(), tx, t.ID, "live")
	})
	if err != nil {
		return err
	}
	writeJSON(w, http.StatusOK, view)
	return nil
}

const maxMatches = 5000

// checkMatches makes sure every match document has an id (and ids are unique) before storing it.
func checkMatches(matches []json.RawMessage) *apiError {
	if len(matches) > maxMatches {
		return invalid("That fixture list is too large.")
	}
	seen := make(map[string]bool, len(matches))
	for _, raw := range matches {
		var m store.MatchMeta
		if err := json.Unmarshal(raw, &m); err != nil || m.ID == "" {
			return invalid("Every match needs an id.")
		}
		if seen[m.ID] {
			return invalid("Duplicate match ids.")
		}
		seen[m.ID] = true
	}
	return nil
}

func (s *Server) saveMatches(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Upsert       []json.RawMessage `json:"upsert"`
		Remove       []string          `json:"remove"`
		Status       string            `json:"status"`
		BaseRevision int               `json:"baseRevision"`
	}
	if err := decode(w, r, bigBody, &in); err != nil {
		return err
	}
	if err := checkMatches(in.Upsert); err != nil {
		return err
	}
	if in.Status != "" && in.Status != "live" && in.Status != "completed" {
		return invalid("Unknown status.")
	}
	view, err := s.mutate(r, r.PathValue("id"), true, func(tx store.DBTX, t *store.Tournament, _ *store.User) error {
		if t.Status == "registration" {
			return newErr(http.StatusConflict, "locked", "Make the draw first.")
		}
		if in.BaseRevision != t.Revision {
			return newErr(http.StatusConflict, "conflict", "Someone else updated this tournament. Reloaded the latest, please try again.")
		}
		if err := store.DeleteMatches(r.Context(), tx, t.ID, in.Remove); err != nil {
			return err
		}
		if err := store.UpsertMatches(r.Context(), tx, t.ID, in.Upsert); err != nil {
			return err
		}
		if in.Status != "" {
			return store.SetStatus(r.Context(), tx, t.ID, in.Status)
		}
		return nil
	})
	if err != nil {
		return err
	}
	writeJSON(w, http.StatusOK, view)
	return nil
}

func utcPtr(t *time.Time) *time.Time {
	if t == nil {
		return nil
	}
	u := t.UTC()
	return &u
}

// optionalTime reads a patch field that may be absent (unchanged), null (cleared) or a time.
func optionalTime(raw json.RawMessage, what string) (set bool, value *time.Time, aerr *apiError) {
	if len(raw) == 0 {
		return false, nil, nil
	}
	if string(raw) == "null" {
		return true, nil, nil
	}
	var t time.Time
	if err := json.Unmarshal(raw, &t); err != nil {
		return false, nil, invalid("That " + what + " isn't a valid date and time.")
	}
	return true, utcPtr(&t), nil
}
