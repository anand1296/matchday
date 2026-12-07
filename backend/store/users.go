package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"github.com/lib/pq"
)

// Roles. The superadmin runs the site and grants admin; admins (and the superadmin) create tournaments.
const (
	RoleUser       = "user"
	RoleAdmin      = "admin"
	RoleSuperadmin = "superadmin"
)

// CanCreateTournaments reports whether the role may create tournaments.
func CanCreateTournaments(role string) bool { return role == RoleAdmin || role == RoleSuperadmin }

// User is an account. DOB is a YYYY-MM-DD string; Sports is the raw rating list.
type User struct {
	ID        string          `json:"id"`
	Role      string          `json:"role"`
	Name      string          `json:"name"`
	Username  string          `json:"username"`
	DOB       string          `json:"dob"`
	Email     *string         `json:"email"`
	Phone     *string         `json:"phone"`
	CreatedAt time.Time       `json:"createdAt"`
	Sports    json.RawMessage `json:"sports"`
	// PasswordHash is write-only: CreateUser stores it, reads never return it.
	PasswordHash string `json:"-"`
}

const userColumns = `u.id, u.username, u.name, to_char(u.dob, 'YYYY-MM-DD'), u.email, u.phone, u.sports, u.created_at, u.role`

func scanUser(row interface{ Scan(...any) error }) (*User, error) {
	var u User
	var sports []byte
	if err := row.Scan(&u.ID, &u.Username, &u.Name, &u.DOB, &u.Email, &u.Phone, &sports, &u.CreatedAt, &u.Role); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	u.Sports = sports
	return &u, nil
}

func isUniqueViolation(err error) bool {
	var pqErr *pq.Error
	return errors.As(err, &pqErr) && pqErr.Code == "23505"
}

// CreateUser inserts an account; a taken username yields ErrConflict.
func CreateUser(ctx context.Context, q DBTX, u *User) error {
	if u.Role == "" {
		u.Role = RoleUser
	}
	if u.Sports == nil {
		u.Sports = json.RawMessage(`[]`)
	}
	_, err := q.ExecContext(ctx,
		`INSERT INTO users (id, username, name, dob, email, phone, sports, created_at, role, password_hash)
		 VALUES ($1, $2, $3, $4::date, $5, $6, $7::jsonb, $8, $9, $10)`,
		u.ID, u.Username, u.Name, u.DOB, u.Email, u.Phone, []byte(u.Sports), u.CreatedAt, u.Role, u.PasswordHash)
	if isUniqueViolation(err) {
		return ErrConflict
	}
	return err
}

// UserByID loads one account.
func UserByID(ctx context.Context, q DBTX, id string) (*User, error) {
	return scanUser(q.QueryRowContext(ctx, `SELECT `+userColumns+` FROM users u WHERE u.id = $1`, id))
}

// UserByUsername loads one account by its (lower-case) username.
func UserByUsername(ctx context.Context, q DBTX, username string) (*User, error) {
	return scanUser(q.QueryRowContext(ctx, `SELECT `+userColumns+` FROM users u WHERE u.username = $1`, username))
}

// PasswordHash returns the stored hash ("" for an account that has not set a password yet).
func PasswordHash(ctx context.Context, q DBTX, id string) (string, error) {
	var hash string
	err := q.QueryRowContext(ctx, `SELECT password_hash FROM users WHERE id = $1`, id).Scan(&hash)
	if errors.Is(err, sql.ErrNoRows) {
		return "", ErrNotFound
	}
	return hash, err
}

// SetPasswordHash replaces an account's password hash.
func SetPasswordHash(ctx context.Context, q DBTX, id, hash string) error {
	_, err := q.ExecContext(ctx, `UPDATE users SET password_hash = $2 WHERE id = $1`, id, hash)
	return err
}

// UpdateProfile changes the editable profile fields.
func UpdateProfile(ctx context.Context, q DBTX, id, name string, email, phone *string) error {
	_, err := q.ExecContext(ctx, `UPDATE users SET name = $2, email = $3, phone = $4 WHERE id = $1`, id, name, email, phone)
	return err
}

// SetUserSports replaces a user's sport ratings.
func SetUserSports(ctx context.Context, q DBTX, id string, sports json.RawMessage) error {
	_, err := q.ExecContext(ctx, `UPDATE users SET sports = $2::jsonb WHERE id = $1`, id, []byte(sports))
	return err
}

// DeleteUser removes the account. Tournaments they own go with it (ON DELETE CASCADE); in other
// tournaments they remain as a plain name.
func DeleteUser(ctx context.Context, q DBTX, id string) error {
	if _, err := q.ExecContext(ctx, `UPDATE players SET username = NULL WHERE user_id = $1`, id); err != nil {
		return err
	}
	_, err := q.ExecContext(ctx, `DELETE FROM users WHERE id = $1`, id)
	return err
}

// ---------------------------------------------------------------- sessions

// CreateSession stores a hashed session token.
func CreateSession(ctx context.Context, q DBTX, tokenHash []byte, userID string, expires time.Time) error {
	_, err := q.ExecContext(ctx, `INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)`, tokenHash, userID, expires)
	return err
}

// UserBySession resolves a live session to its user.
func UserBySession(ctx context.Context, q DBTX, tokenHash []byte) (*User, error) {
	return scanUser(q.QueryRowContext(ctx,
		`SELECT `+userColumns+` FROM sessions s JOIN users u ON u.id = s.user_id
		 WHERE s.token_hash = $1 AND s.expires_at > now()`, tokenHash))
}

// DeleteSession signs out one session.
func DeleteSession(ctx context.Context, q DBTX, tokenHash []byte) error {
	_, err := q.ExecContext(ctx, `DELETE FROM sessions WHERE token_hash = $1`, tokenHash)
	return err
}

// PurgeExpiredSessions removes sessions past their expiry; called opportunistically on sign-in.
func PurgeExpiredSessions(ctx context.Context, q DBTX) error {
	_, err := q.ExecContext(ctx, `DELETE FROM sessions WHERE expires_at <= now()`)
	return err
}

// ------------------------------------------------------------ custom sports

// CustomSport is a user-defined game; Def is the full definition the browser renders.
type CustomSport struct {
	ID        string
	Name      string
	CreatedBy string
	Def       json.RawMessage
}

// ListCustomSports returns every custom game, oldest first.
func ListCustomSports(ctx context.Context, q DBTX) ([]CustomSport, error) {
	rows, err := q.QueryContext(ctx, `SELECT id, name, created_by, def FROM custom_sports ORDER BY created_at, id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []CustomSport
	for rows.Next() {
		var s CustomSport
		var def []byte
		if err := rows.Scan(&s.ID, &s.Name, &s.CreatedBy, &def); err != nil {
			return nil, err
		}
		s.Def = def
		out = append(out, s)
	}
	return out, rows.Err()
}

// GetCustomSport loads one custom game.
func GetCustomSport(ctx context.Context, q DBTX, id string) (*CustomSport, error) {
	var s CustomSport
	var def []byte
	err := q.QueryRowContext(ctx, `SELECT id, name, created_by, def FROM custom_sports WHERE id = $1`, id).Scan(&s.ID, &s.Name, &s.CreatedBy, &def)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	s.Def = def
	return &s, err
}

// CreateCustomSport stores a new custom game; a duplicate id or name yields ErrConflict.
func CreateCustomSport(ctx context.Context, q DBTX, s *CustomSport) error {
	_, err := q.ExecContext(ctx, `INSERT INTO custom_sports (id, name, created_by, def) VALUES ($1, $2, $3, $4::jsonb)`,
		s.ID, s.Name, s.CreatedBy, []byte(s.Def))
	if isUniqueViolation(err) {
		return ErrConflict
	}
	return err
}

// SportInUse reports whether any tournament uses the sport.
func SportInUse(ctx context.Context, q DBTX, id string) (bool, error) {
	var used bool
	err := q.QueryRowContext(ctx, `SELECT EXISTS (SELECT 1 FROM tournaments WHERE sport_id = $1)`, id).Scan(&used)
	return used, err
}

// DeleteCustomSport removes the game and drops it from every user's ratings.
func DeleteCustomSport(ctx context.Context, q DBTX, id string) error {
	if _, err := q.ExecContext(ctx,
		`UPDATE users SET sports = COALESCE((
			SELECT jsonb_agg(e) FROM jsonb_array_elements(sports) e WHERE e->>'sportId' <> $1
		), '[]'::jsonb) WHERE sports @> jsonb_build_array(jsonb_build_object('sportId', $1::text))`, id); err != nil {
		return err
	}
	_, err := q.ExecContext(ctx, `DELETE FROM custom_sports WHERE id = $1`, id)
	return err
}

// SetRole changes a user's role.
func SetRole(ctx context.Context, q DBTX, id, role string) error {
	_, err := q.ExecContext(ctx, `UPDATE users SET role = $2 WHERE id = $1`, id, role)
	return err
}

// Person is a row of the superadmin's people list.
type Person struct {
	ID        string    `json:"id"`
	Name      string    `json:"name"`
	Username  string    `json:"username"`
	Role      string    `json:"role"`
	CreatedAt time.Time `json:"createdAt"`
}

// ListPeople returns every account, superadmin first, then by sign-up date.
func ListPeople(ctx context.Context, q DBTX) ([]Person, error) {
	rows, err := q.QueryContext(ctx, `SELECT id, name, username, role, created_at FROM users
		ORDER BY (role = 'superadmin') DESC, created_at, id LIMIT 2000`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Person{}
	for rows.Next() {
		var p Person
		if err := rows.Scan(&p.ID, &p.Name, &p.Username, &p.Role, &p.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

// PersonByID loads one row for the people list.
func PersonByID(ctx context.Context, q DBTX, id string) (*Person, error) {
	var p Person
	err := q.QueryRowContext(ctx, `SELECT id, name, username, role, created_at FROM users WHERE id = $1`, id).
		Scan(&p.ID, &p.Name, &p.Username, &p.Role, &p.CreatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	return &p, err
}

// HasSuperadmin reports whether a superadmin account exists.
func HasSuperadmin(ctx context.Context, q DBTX) (bool, error) {
	var ok bool
	err := q.QueryRowContext(ctx, `SELECT EXISTS (SELECT 1 FROM users WHERE role = 'superadmin')`).Scan(&ok)
	return ok, err
}

// RenameUser changes a username (callers have validated it); a taken one yields ErrConflict.
// Names kept on tournament rosters follow it.
func RenameUser(ctx context.Context, q DBTX, id, username string) error {
	res, err := q.ExecContext(ctx, `UPDATE users SET username = $2 WHERE id = $1`, id, username)
	if isUniqueViolation(err) {
		return ErrConflict
	}
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return ErrNotFound
	}
	_, err = q.ExecContext(ctx, `UPDATE players SET username = $2 WHERE user_id = $1`, id, username)
	return err
}

// DeleteUserSessions signs a person out everywhere.
func DeleteUserSessions(ctx context.Context, q DBTX, id string) error {
	_, err := q.ExecContext(ctx, `DELETE FROM sessions WHERE user_id = $1`, id)
	return err
}

// SearchUsers finds accounts whose name or username contains q (case-insensitive), for an
// organiser adding registered players. Usernames that start with q come first.
func SearchUsers(ctx context.Context, q DBTX, query string, limit int) ([]User, error) {
	like := "%" + strings.NewReplacer(`\`, `\\`, "%", `\%`, "_", `\_`).Replace(strings.ToLower(query)) + "%"
	rows, err := q.QueryContext(ctx, `SELECT `+userColumns+` FROM users u
		WHERE lower(u.username) LIKE $1 OR lower(u.name) LIKE $1
		ORDER BY (lower(u.username) LIKE $2) DESC, lower(u.name), u.id LIMIT $3`,
		like, strings.TrimSuffix(like[1:], "%")+"%", limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []User{}
	for rows.Next() {
		u, err := scanUser(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *u)
	}
	return out, rows.Err()
}
