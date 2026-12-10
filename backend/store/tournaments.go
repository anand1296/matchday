package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"time"

	"github.com/lib/pq"
)

// Admin is an organiser of a tournament.
type Admin struct {
	UserID   string `json:"userId"`
	Username string `json:"username"`
}

// Player is someone taking part; UserID is nil for guests an organiser added by hand.
type Player struct {
	ID       string   `json:"id"`
	UserID   *string  `json:"userId"`
	Username *string  `json:"username"`
	Name     string   `json:"name"`
	Rating   *float64 `json:"rating"`
	// Specialization and Skills are set for sports that define them (cricket roles, batting/bowling).
	Specialization *string        `json:"specialization"`
	Skills         map[string]int `json:"skills"`
	JoinedAt       time.Time      `json:"joinedAt"`
}

// Entry is one participant in the draw: a player, a pair or a team.
type Entry struct {
	ID        string   `json:"id"`
	Name      string   `json:"name"`
	PlayerIDs []string `json:"playerIds"`
	Seed      *int     `json:"seed"`
	Group     *string  `json:"group"`
}

// MatchMeta is the part of a match document the server indexes; the rest stays opaque.
type MatchMeta struct {
	ID     string `json:"id"`
	Stage  string `json:"stage"`
	Round  int    `json:"round"`
	Index  int    `json:"index"`
	Status string `json:"status"`
}

// Tournament is the whole document the web app works with.
type Tournament struct {
	ID                   string            `json:"id"`
	Name                 string            `json:"name"`
	SportID              string            `json:"sportId"`
	OwnerID              string            `json:"ownerId"`
	Admins               []Admin           `json:"admins"`
	Status               string            `json:"status"`
	Config               json.RawMessage   `json:"config"`
	RegistrationDeadline time.Time         `json:"registrationDeadline"`
	MaxEntries           *int              `json:"maxEntries"`
	Description          string            `json:"description"`
	StartsAt             *time.Time        `json:"startsAt"`
	EndsAt               *time.Time        `json:"endsAt"`
	Venue                string            `json:"venue"`
	CreatedAt            time.Time         `json:"createdAt"`
	Revision             int               `json:"revision"`
	Players              []Player          `json:"players"`
	Entries              []Entry           `json:"entries"`
	Matches              []json.RawMessage `json:"matches"`
	OwnerName            string            `json:"-"`
}

// Summary is a row of the tournament list.
type Summary struct {
	ID                   string     `json:"id"`
	Name                 string     `json:"name"`
	SportID              string     `json:"sportId"`
	Status               string     `json:"status"`
	Kind                 string     `json:"kind"`
	Format               string     `json:"format"`
	Participants         int        `json:"participants"`
	RegistrationDeadline time.Time  `json:"registrationDeadline"`
	StartsAt             *time.Time `json:"startsAt"`
	EndsAt               *time.Time `json:"endsAt"`
	Venue                string     `json:"venue"`
	OwnerName            string     `json:"ownerName"`
	CreatedAt            time.Time  `json:"createdAt"`
}

// ListTournaments returns every tournament, newest first.
func ListTournaments(ctx context.Context, q DBTX) ([]Summary, error) {
	rows, err := q.QueryContext(ctx, `
		SELECT t.id, t.name, t.sport_id, t.status, t.config->>'kind', t.config->>'format',
		       (SELECT count(*) FROM entries e WHERE e.tournament_id = t.id),
		       t.registration_deadline, t.starts_at, t.ends_at, t.venue, u.name, t.created_at
		FROM tournaments t JOIN users u ON u.id = t.owner_id
		ORDER BY t.created_at DESC, t.id LIMIT 500`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Summary{}
	for rows.Next() {
		var s Summary
		if err := rows.Scan(&s.ID, &s.Name, &s.SportID, &s.Status, &s.Kind, &s.Format, &s.Participants, &s.RegistrationDeadline, &s.StartsAt, &s.EndsAt, &s.Venue, &s.OwnerName, &s.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, s)
	}
	return out, rows.Err()
}

// InsertTournament creates a tournament and makes its owner the first organiser.
func InsertTournament(ctx context.Context, q DBTX, t *Tournament) error {
	if _, err := q.ExecContext(ctx, `
		INSERT INTO tournaments (id, name, sport_id, owner_id, status, config, registration_deadline, max_entries, description,
		                         starts_at, ends_at, venue, revision, created_at)
		VALUES ($1, $2, $3, $4, 'registration', $5::jsonb, $6, $7, $8, $9, $10, $11, 1, $12)`,
		t.ID, t.Name, t.SportID, t.OwnerID, []byte(t.Config), t.RegistrationDeadline, t.MaxEntries, t.Description,
		t.StartsAt, t.EndsAt, t.Venue, t.CreatedAt); err != nil {
		if isUniqueViolation(err) {
			return ErrConflict
		}
		return err
	}
	_, err := q.ExecContext(ctx, `INSERT INTO tournament_admins (tournament_id, user_id) VALUES ($1, $2)`, t.ID, t.OwnerID)
	return err
}

// LoadTournament reads the whole document. With lock it takes a row lock first (inside a transaction),
// which serialises concurrent writers on the same tournament.
func LoadTournament(ctx context.Context, q DBTX, id string, lock bool) (*Tournament, error) {
	query := `
		SELECT t.id, t.name, t.sport_id, t.owner_id, t.status, t.config, t.registration_deadline, t.max_entries,
		       t.description, t.starts_at, t.ends_at, t.venue, t.created_at, t.revision, u.name
		FROM tournaments t JOIN users u ON u.id = t.owner_id WHERE t.id = $1`
	if lock {
		query += ` FOR UPDATE OF t`
	}
	var t Tournament
	var config []byte
	err := q.QueryRowContext(ctx, query, id).Scan(&t.ID, &t.Name, &t.SportID, &t.OwnerID, &t.Status, &config, &t.RegistrationDeadline,
		&t.MaxEntries, &t.Description, &t.StartsAt, &t.EndsAt, &t.Venue, &t.CreatedAt, &t.Revision, &t.OwnerName)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	t.Config = config
	t.Admins, t.Players, t.Entries, t.Matches = []Admin{}, []Player{}, []Entry{}, []json.RawMessage{}

	rows, err := q.QueryContext(ctx, `
		SELECT a.user_id, u.username FROM tournament_admins a JOIN users u ON u.id = a.user_id
		WHERE a.tournament_id = $1 ORDER BY (a.user_id = $2) DESC, u.username`, id, t.OwnerID)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var a Admin
		if err := rows.Scan(&a.UserID, &a.Username); err != nil {
			rows.Close()
			return nil, err
		}
		t.Admins = append(t.Admins, a)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}

	rows, err = q.QueryContext(ctx, `SELECT id, user_id, username, name, rating::float8, specialization, skills, joined_at FROM players WHERE tournament_id = $1 ORDER BY joined_at, id`, id)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var p Player
		var skills []byte
		if err := rows.Scan(&p.ID, &p.UserID, &p.Username, &p.Name, &p.Rating, &p.Specialization, &skills, &p.JoinedAt); err != nil {
			rows.Close()
			return nil, err
		}
		if len(skills) > 0 {
			if err := json.Unmarshal(skills, &p.Skills); err != nil {
				rows.Close()
				return nil, err
			}
		}
		t.Players = append(t.Players, p)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}

	rows, err = q.QueryContext(ctx, `
		SELECT e.id, e.name, e.seed, e.grp,
		       COALESCE((SELECT array_agg(ep.player_id ORDER BY ep.position) FROM entry_players ep WHERE ep.entry_id = e.id), '{}')
		FROM entries e WHERE e.tournament_id = $1 ORDER BY e.position, e.id`, id)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var e Entry
		if err := rows.Scan(&e.ID, &e.Name, &e.Seed, &e.Group, pq.Array(&e.PlayerIDs)); err != nil {
			rows.Close()
			return nil, err
		}
		if e.PlayerIDs == nil {
			e.PlayerIDs = []string{}
		}
		t.Entries = append(t.Entries, e)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}

	rows, err = q.QueryContext(ctx, `SELECT data FROM matches WHERE tournament_id = $1 ORDER BY stage, round, idx, id`, id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var data []byte
		if err := rows.Scan(&data); err != nil {
			return nil, err
		}
		t.Matches = append(t.Matches, json.RawMessage(data))
	}
	return &t, rows.Err()
}

// BumpRevision increments the revision and returns the new value.
func BumpRevision(ctx context.Context, q DBTX, id string) (int, error) {
	var rev int
	err := q.QueryRowContext(ctx, `UPDATE tournaments SET revision = revision + 1 WHERE id = $1 RETURNING revision`, id).Scan(&rev)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, ErrNotFound
	}
	return rev, err
}

// TournamentPatch lists the editable details; nil means unchanged. ClearMax sets the limit to NULL.
type TournamentPatch struct {
	Name        *string
	Description *string
	Deadline    *time.Time
	MaxEntries  *int
	ClearMax    bool
	// Schedule: Set* applies StartsAt/EndsAt as given (nil clears it). Venue nil means unchanged.
	SetStarts bool
	StartsAt  *time.Time
	SetEnds   bool
	EndsAt    *time.Time
	Venue     *string
}

// UpdateTournament applies a details patch.
func UpdateTournament(ctx context.Context, q DBTX, id string, p TournamentPatch) error {
	_, err := q.ExecContext(ctx, `
		UPDATE tournaments SET
			name = COALESCE($2, name),
			description = COALESCE($3, description),
			registration_deadline = COALESCE($4, registration_deadline),
			max_entries = CASE WHEN $6::boolean THEN NULL ELSE COALESCE($5, max_entries) END,
			starts_at = CASE WHEN $7::boolean THEN $8::timestamptz ELSE starts_at END,
			ends_at = CASE WHEN $9::boolean THEN $10::timestamptz ELSE ends_at END,
			venue = COALESCE($11, venue)
		WHERE id = $1`, id, p.Name, p.Description, p.Deadline, p.MaxEntries, p.ClearMax, p.SetStarts, p.StartsAt, p.SetEnds, p.EndsAt, p.Venue)
	return err
}

// SetStatus changes the lifecycle status.
func SetStatus(ctx context.Context, q DBTX, id, status string) error {
	_, err := q.ExecContext(ctx, `UPDATE tournaments SET status = $2 WHERE id = $1`, id, status)
	return err
}

// SetConfig replaces the stored configuration (the draw may tune it).
func SetConfig(ctx context.Context, q DBTX, id string, config json.RawMessage) error {
	_, err := q.ExecContext(ctx, `UPDATE tournaments SET config = $2::jsonb WHERE id = $1`, id, []byte(config))
	return err
}

// DeleteTournament removes it and everything that belongs to it.
func DeleteTournament(ctx context.Context, q DBTX, id string) error {
	_, err := q.ExecContext(ctx, `DELETE FROM tournaments WHERE id = $1`, id)
	return err
}

// AddAdmin makes a user an organiser (no-op if they already are).
func AddAdmin(ctx context.Context, q DBTX, id, userID string) error {
	_, err := q.ExecContext(ctx, `INSERT INTO tournament_admins (tournament_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, id, userID)
	return err
}

// RemoveAdmin revokes organiser rights.
func RemoveAdmin(ctx context.Context, q DBTX, id, userID string) error {
	_, err := q.ExecContext(ctx, `DELETE FROM tournament_admins WHERE tournament_id = $1 AND user_id = $2`, id, userID)
	return err
}

// ReplaceRoster stores a complete roster (players and their entries), replacing the old one.
func ReplaceRoster(ctx context.Context, q DBTX, id string, players []Player, entries []Entry) error {
	// Entries first: entry_players references players.
	if _, err := q.ExecContext(ctx, `DELETE FROM entries WHERE tournament_id = $1`, id); err != nil {
		return err
	}
	if _, err := q.ExecContext(ctx, `DELETE FROM players WHERE tournament_id = $1`, id); err != nil {
		return err
	}
	for _, p := range players {
		if _, err := q.ExecContext(ctx,
			`INSERT INTO players (id, tournament_id, user_id, username, name, rating, specialization, skills, joined_at)
			 VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9)`,
			p.ID, id, p.UserID, p.Username, p.Name, p.Rating, p.Specialization, skillsJSON(p.Skills), p.JoinedAt); err != nil {
			if isUniqueViolation(err) {
				return ErrConflict
			}
			return err
		}
	}
	for i, e := range entries {
		if _, err := q.ExecContext(ctx,
			`INSERT INTO entries (id, tournament_id, name, seed, grp, position) VALUES ($1, $2, $3, $4, $5, $6)`,
			e.ID, id, e.Name, e.Seed, e.Group, i); err != nil {
			if isUniqueViolation(err) {
				return ErrConflict
			}
			return err
		}
		for j, pid := range e.PlayerIDs {
			if _, err := q.ExecContext(ctx, `INSERT INTO entry_players (entry_id, player_id, position) VALUES ($1, $2, $3)`, e.ID, pid, j); err != nil {
				if isUniqueViolation(err) {
					return ErrConflict
				}
				return err
			}
		}
	}
	return nil
}

// UpsertMatches inserts or updates match documents.
func UpsertMatches(ctx context.Context, q DBTX, id string, matches []json.RawMessage) error {
	for _, raw := range matches {
		var m MatchMeta
		if err := json.Unmarshal(raw, &m); err != nil || m.ID == "" {
			return ErrConflict
		}
		if _, err := q.ExecContext(ctx, `
			INSERT INTO matches (id, tournament_id, stage, round, idx, status, data) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)
			ON CONFLICT (id) DO UPDATE SET stage = EXCLUDED.stage, round = EXCLUDED.round, idx = EXCLUDED.idx,
			                               status = EXCLUDED.status, data = EXCLUDED.data
			WHERE matches.tournament_id = EXCLUDED.tournament_id`,
			m.ID, id, m.Stage, m.Round, m.Index, m.Status, []byte(raw)); err != nil {
			return err
		}
	}
	return nil
}

// DeleteMatches removes matches by id (only within this tournament).
func DeleteMatches(ctx context.Context, q DBTX, id string, ids []string) error {
	if len(ids) == 0 {
		return nil
	}
	_, err := q.ExecContext(ctx, `DELETE FROM matches WHERE tournament_id = $1 AND id = ANY($2)`, id, pq.Array(ids))
	return err
}

// ReplaceDraw stores the entries (now seeded and grouped) and the generated fixtures.
func ReplaceDraw(ctx context.Context, q DBTX, id string, entries []Entry, matches []json.RawMessage) error {
	if _, err := q.ExecContext(ctx, `DELETE FROM matches WHERE tournament_id = $1`, id); err != nil {
		return err
	}
	for i, e := range entries {
		res, err := q.ExecContext(ctx, `UPDATE entries SET name = $3, seed = $4, grp = $5, position = $6 WHERE id = $1 AND tournament_id = $2`,
			e.ID, id, e.Name, e.Seed, e.Group, i)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return ErrConflict
		}
	}
	return UpsertMatches(ctx, q, id, matches)
}

// skillsJSON stores per-skill ratings as JSON, or NULL when there are none.
func skillsJSON(skills map[string]int) any {
	if len(skills) == 0 {
		return nil
	}
	b, _ := json.Marshal(skills)
	return string(b)
}
