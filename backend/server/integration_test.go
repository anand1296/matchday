package server

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"
)

// These tests run the real server against a real Postgres. They are skipped unless
// TEST_DATABASE_URL points at a scratch database (CI provides one; locally see docs/CONTRIBUTING.md).

type client struct {
	t    *testing.T
	base string
	http *http.Client
}

func newClient(t *testing.T, base string) *client {
	jar, _ := cookiejar.New(nil)
	return &client{t: t, base: base, http: &http.Client{Jar: jar}}
}

func (c *client) call(method, path string, body any, out any) int {
	c.t.Helper()
	var payload string
	if body != nil {
		b, _ := json.Marshal(body)
		payload = string(b)
	}
	req, _ := http.NewRequest(method, c.base+"/api"+path, strings.NewReader(payload))
	req.Header.Set(csrfHeader, "1")
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	res, err := c.http.Do(req)
	if err != nil {
		c.t.Fatal(err)
	}
	defer res.Body.Close()
	if out != nil && res.StatusCode != http.StatusNoContent {
		if err := json.NewDecoder(res.Body).Decode(out); err != nil {
			c.t.Fatalf("decode %s %s: %v", method, path, err)
		}
	}
	return res.StatusCode
}

func integrationServer(t *testing.T, superadmin string) *httptest.Server {
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("TEST_DATABASE_URL not set")
	}
	srv, err := Build(context.Background(), Config{DatabaseURL: url, AutoMigrate: true, LoginPerHour: 1000, SuperadminUsername: superadmin})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = srv.Close() })
	return httptest.NewServer(srv.Handler())
}

type tv struct {
	ID       string `json:"id"`
	Status   string `json:"status"`
	Revision int    `json:"revision"`
	Viewer   struct {
		IsAdmin  bool    `json:"isAdmin"`
		PlayerID *string `json:"playerId"`
	} `json:"viewer"`
	Players []struct {
		ID string `json:"id"`
	} `json:"players"`
	Entries []struct {
		ID        string   `json:"id"`
		PlayerIDs []string `json:"playerIds"`
	} `json:"entries"`
	Matches []json.RawMessage `json:"matches"`
}

const testPassword = "correct horse battery"

func signUp(t *testing.T, c *client, username string) {
	t.Helper()
	code := c.call("POST", "/auth/signup", map[string]any{
		"name": strings.ToUpper(username[:1]) + username[1:], "username": username, "dob": "1996-12-25", "password": testPassword,
		"sports": []map[string]any{{"sportId": "chess", "rating": 6}},
	}, nil)
	if code != http.StatusCreated {
		t.Fatalf("signup %s = %d", username, code)
	}
}

func TestTournamentLifecycle(t *testing.T) {
	suffix := strings.ToLower(time.Now().Format("150405"))
	ts := integrationServer(t, "org"+suffix)
	defer ts.Close()
	admin, p1, p2, p3 := newClient(t, ts.URL), newClient(t, ts.URL), newClient(t, ts.URL), newClient(t, ts.URL)
	signUp(t, admin, "org"+suffix)
	for i, c := range []*client{p1, p2, p3} {
		signUp(t, c, "plr"+string(rune('a'+i))+suffix)
	}

	// Duplicate usernames and wrong sign-ins are refused.
	if code := newClient(t, ts.URL).call("POST", "/auth/signup", map[string]any{"name": "X", "username": "org" + suffix, "dob": "1990-01-01", "password": testPassword, "sports": []any{}}, nil); code != http.StatusConflict {
		t.Errorf("duplicate username = %d", code)
	}
	if code := newClient(t, ts.URL).call("POST", "/auth/login", map[string]any{"username": "org" + suffix, "password": "wrong password!"}, nil); code != http.StatusUnauthorized {
		t.Errorf("wrong password = %d", code)
	}
	// A date of birth is no longer a way in once a password exists.
	if code := newClient(t, ts.URL).call("POST", "/auth/login", map[string]any{"username": "org" + suffix, "dob": "1996-12-25", "password": "wrong password!"}, nil); code != http.StatusUnauthorized {
		t.Errorf("dob with wrong password = %d", code)
	}
	if code := newClient(t, ts.URL).call("POST", "/auth/login", map[string]any{"username": "org" + suffix, "password": testPassword}, nil); code != http.StatusOK {
		t.Errorf("right password = %d", code)
	}
	// Changing a password needs the current one.
	if code := p1.call("PUT", "/me/password", map[string]any{"current": "nope nope nope", "new": "a brand new one"}, nil); code != http.StatusForbidden {
		t.Errorf("change with wrong current = %d", code)
	}
	if code := p1.call("PUT", "/me/password", map[string]any{"current": testPassword, "new": "a brand new one"}, nil); code != http.StatusNoContent {
		t.Errorf("change password = %d", code)
	}
	if code := newClient(t, ts.URL).call("POST", "/auth/login", map[string]any{"username": "plra" + suffix, "password": testPassword}, nil); code != http.StatusUnauthorized {
		t.Errorf("old password after change = %d", code)
	}
	if code := newClient(t, ts.URL).call("POST", "/auth/login", map[string]any{"username": "plra" + suffix, "password": "a brand new one"}, nil); code != http.StatusOK {
		t.Errorf("new password = %d", code)
	}

	// Only admins create tournaments: a plain user is refused until the superadmin promotes them.
	newTournament := map[string]any{
		"name": "Integration Open", "sportId": "chess", "description": "", "maxEntries": nil,
		"registrationDeadline": time.Now().Add(48 * time.Hour).UTC().Format(time.RFC3339),
		"config":               map[string]any{"kind": "single", "format": "swiss", "swissRounds": 2},
	}
	if code := p1.call("POST", "/tournaments", newTournament, nil); code != http.StatusForbidden {
		t.Errorf("player creating a tournament = %d, want 403", code)
	}
	if code := p1.call("GET", "/people", nil, nil); code != http.StatusForbidden {
		t.Errorf("player listing people = %d, want 403", code)
	}
	// The super admin can add, rename, reset and delete people; nobody else can.
	if code := p1.call("POST", "/people", map[string]any{"name": "Z", "username": "zed" + suffix, "dob": "1990-01-01", "password": testPassword}, nil); code != http.StatusForbidden {
		t.Errorf("player adding a person = %d, want 403", code)
	}
	var added struct{ ID, Username string }
	if code := admin.call("POST", "/people", map[string]any{"name": "Zed", "username": "zed" + suffix, "dob": "1990-01-01", "password": testPassword}, &added); code != http.StatusCreated {
		t.Fatalf("superadmin adding a person = %d", code)
	}
	zed := newClient(t, ts.URL)
	if code := zed.call("POST", "/auth/login", map[string]any{"username": "zed" + suffix, "password": testPassword}, nil); code != http.StatusOK {
		t.Errorf("added person can't sign in = %d", code)
	}
	if code := admin.call("PUT", "/people/"+added.ID+"/password", map[string]any{"password": "reset by the boss"}, nil); code != http.StatusNoContent {
		t.Errorf("reset password = %d", code)
	}
	var boot struct {
		User *struct{ ID string } `json:"user"`
	}
	if code := zed.call("GET", "/bootstrap", nil, &boot); code != http.StatusOK || boot.User != nil {
		t.Errorf("session after reset still signed in (code %d)", code)
	}
	if code := newClient(t, ts.URL).call("POST", "/auth/login", map[string]any{"username": "zed" + suffix, "password": "reset by the boss"}, nil); code != http.StatusOK {
		t.Errorf("sign in after reset = %d", code)
	}
	if code := admin.call("PUT", "/people/"+added.ID+"/username", map[string]any{"username": "plra" + suffix}, nil); code != http.StatusConflict {
		t.Errorf("rename to a taken name = %d, want 409", code)
	}
	if code := admin.call("PUT", "/people/"+added.ID+"/username", map[string]any{"username": "zedd" + suffix}, nil); code != http.StatusOK {
		t.Errorf("rename = %d", code)
	}
	if code := admin.call("DELETE", "/people/"+added.ID, nil, nil); code != http.StatusNoContent {
		t.Errorf("delete person = %d", code)
	}
	if code := newClient(t, ts.URL).call("POST", "/auth/login", map[string]any{"username": "zedd" + suffix, "password": "reset by the boss"}, nil); code != http.StatusUnauthorized {
		t.Errorf("sign in after delete = %d, want 401", code)
	}
	var people []struct{ ID, Username, Role string }
	if code := admin.call("GET", "/people", nil, &people); code != http.StatusOK || len(people) == 0 {
		t.Fatalf("superadmin listing people = %d", code)
	}

	// A 5-a-side cricket tournament: the organiser finds registered people and adds them, linked
	// to their accounts; a guest's role and skills are checked and the rating worked out from them.
	var box tv
	if code := admin.call("POST", "/tournaments", map[string]any{
		"name": "Box Cricket", "sportId": "cricket", "description": "", "maxEntries": nil,
		"registrationDeadline": time.Now().Add(48 * time.Hour).UTC().Format(time.RFC3339),
		"config":               map[string]any{"kind": "team", "format": "league", "teamSize": 5},
	}, &box); code != http.StatusCreated {
		t.Fatalf("create 5-a-side cricket = %d", code)
	}
	boxPath := "/tournaments/" + box.ID
	var found []struct{ ID, Username string }
	if code := admin.call("GET", boxPath+"/candidates?q=plr", nil, &found); code != http.StatusOK || len(found) == 0 {
		t.Fatalf("candidates = %d (%d found)", code, len(found))
	}
	if code := p1.call("GET", boxPath+"/candidates?q=", nil, nil); code != http.StatusForbidden {
		t.Errorf("player searching candidates = %d, want 403", code)
	}
	ids := []string{}
	for _, f := range found {
		ids = append(ids, f.ID)
	}
	var withPlayers tv
	if code := admin.call("POST", boxPath+"/players", map[string]any{"userIds": append(ids, ids[0])}, &withPlayers); code != http.StatusOK || len(withPlayers.Players) != len(ids) {
		t.Errorf("add players = %d, %d players (want %d, duplicates skipped)", code, len(withPlayers.Players), len(ids))
	}
	if code := p1.call("POST", boxPath+"/players", map[string]any{"userIds": ids}, nil); code != http.StatusForbidden {
		t.Errorf("player adding players = %d, want 403", code)
	}
	var again []struct{ ID string }
	if admin.call("GET", boxPath+"/candidates?q=plr", nil, &again); len(again) != 0 {
		t.Errorf("people already in are still offered: %d", len(again))
	}
	guest := func(skills map[string]int, role string) map[string]any {
		return map[string]any{"players": []map[string]any{{"id": "g1", "name": "Guest", "rating": nil, "specialization": role, "skills": skills, "joinedAt": time.Now().UTC()}}, "entries": []any{}}
	}
	if code := admin.call("PUT", boxPath+"/roster", guest(map[string]int{"batting": 7}, "bowler"), nil); code != http.StatusBadRequest {
		t.Errorf("guest missing a skill = %d, want 400", code)
	}
	if code := admin.call("PUT", boxPath+"/roster", guest(map[string]int{"batting": 7, "bowling": 6}, "goalkeeper"), nil); code != http.StatusBadRequest {
		t.Errorf("guest with a football role = %d, want 400", code)
	}
	var guestView struct {
		Players []struct {
			Rating         *float64       `json:"rating"`
			Specialization *string        `json:"specialization"`
			Skills         map[string]int `json:"skills"`
		} `json:"players"`
	}
	if code := admin.call("PUT", boxPath+"/roster", guest(map[string]int{"batting": 7, "bowling": 6}, "all-rounder"), &guestView); code != http.StatusOK ||
		len(guestView.Players) != 1 || guestView.Players[0].Rating == nil || *guestView.Players[0].Rating != 6.5 || guestView.Players[0].Skills["bowling"] != 6 {
		t.Errorf("guest with role and skills = %d %+v", code, guestView.Players)
	}

	// When and where: set on create, shown in the view, served as a calendar file, cleared on update.
	starts := time.Now().Add(72 * time.Hour).UTC().Truncate(time.Minute)
	var timed struct {
		ID       string  `json:"id"`
		StartsAt *string `json:"startsAt"`
		EndsAt   *string `json:"endsAt"`
		Venue    string  `json:"venue"`
	}
	timedInput := map[string]any{
		"name": "Friday Table Tennis", "sportId": "table-tennis", "description": "", "maxEntries": nil,
		"registrationDeadline": time.Now().Add(48 * time.Hour).UTC().Format(time.RFC3339),
		"config":               map[string]any{"kind": "double", "format": "league"},
		"startsAt":             starts.Format(time.RFC3339), "endsAt": starts.Add(time.Hour).Format(time.RFC3339), "venue": "Club hall",
	}
	if code := admin.call("POST", "/tournaments", timedInput, &timed); code != http.StatusCreated || timed.StartsAt == nil || timed.Venue != "Club hall" {
		t.Fatalf("create with a schedule = %d %+v", code, timed)
	}
	timedInput["startsAt"] = time.Now().Add(24 * time.Hour).UTC().Format(time.RFC3339) // before registration closes
	if code := admin.call("POST", "/tournaments", timedInput, nil); code != http.StatusBadRequest {
		t.Errorf("start before the registration deadline = %d, want 400", code)
	}
	res, err := http.Get(ts.URL + "/api/tournaments/" + timed.ID + "/calendar.ics")
	if err != nil {
		t.Fatal(err)
	}
	body, _ := io.ReadAll(res.Body)
	res.Body.Close()
	if res.StatusCode != http.StatusOK || !strings.HasPrefix(res.Header.Get("Content-Type"), "text/calendar") ||
		!strings.Contains(string(body), "DTSTART:"+starts.Format("20060102T150405Z")) || !strings.Contains(string(body), "LOCATION:Club hall") {
		t.Errorf("calendar file = %d %q\n%s", res.StatusCode, res.Header.Get("Content-Type"), body)
	}
	if code := admin.call("PATCH", "/tournaments/"+timed.ID, map[string]any{"endsAt": starts.Add(-time.Hour).Format(time.RFC3339)}, nil); code != http.StatusBadRequest {
		t.Errorf("end before start = %d, want 400", code)
	}
	if code := admin.call("PATCH", "/tournaments/"+timed.ID, map[string]any{"startsAt": nil, "endsAt": nil, "venue": ""}, &timed); code != http.StatusOK || timed.StartsAt != nil || timed.EndsAt != nil || timed.Venue != "" {
		t.Errorf("clearing the schedule = %d %+v", code, timed)
	}
	if res, err := http.Get(ts.URL + "/api/tournaments/" + timed.ID + "/calendar.ics"); err == nil {
		res.Body.Close()
		if res.StatusCode != http.StatusNotFound {
			t.Errorf("calendar without a start = %d, want 404", res.StatusCode)
		}
	}

	// Create a 3-player Swiss chess tournament.
	var created tv
	code := admin.call("POST", "/tournaments", map[string]any{
		"name": "Integration Open", "sportId": "chess", "description": "", "maxEntries": nil,
		"registrationDeadline": time.Now().Add(48 * time.Hour).UTC().Format(time.RFC3339),
		"config":               map[string]any{"kind": "single", "format": "swiss", "swissRounds": 2},
	}, &created)
	if code != http.StatusCreated || !created.Viewer.IsAdmin {
		t.Fatalf("create = %d %+v", code, created)
	}
	path := "/tournaments/" + created.ID

	// Players join; withdrawing and rejoining works; only admins may change the roster.
	for _, c := range []*client{p1, p2, p3} {
		var v tv
		if code := c.call("POST", path+"/join", map[string]any{}, &v); code != http.StatusOK || v.Viewer.PlayerID == nil {
			t.Fatalf("join = %d", code)
		}
	}
	if code := p1.call("POST", path+"/join", map[string]any{}, nil); code != http.StatusConflict {
		t.Errorf("double join = %d", code)
	}
	if code := p3.call("DELETE", path+"/join", nil, nil); code != http.StatusOK {
		t.Errorf("withdraw = %d", code)
	}
	if code := p3.call("POST", path+"/join", map[string]any{}, nil); code != http.StatusOK {
		t.Errorf("rejoin = %d", code)
	}
	if code := p1.call("POST", path+"/draw", map[string]any{"entries": []any{}, "matches": []any{}}, nil); code != http.StatusForbidden && code != http.StatusBadRequest {
		t.Errorf("player drawing = %d", code)
	}

	var view tv
	admin.call("GET", path, nil, &view)
	if len(view.Entries) != 3 || len(view.Players) != 3 {
		t.Fatalf("roster = %d entries, %d players", len(view.Entries), len(view.Players))
	}

	// The organiser draws: three fixtures that mention the entries.
	entries := make([]map[string]any, 0, 3)
	for i, e := range view.Entries {
		entries = append(entries, map[string]any{"id": e.ID, "name": "Entry", "playerIds": e.PlayerIDs, "seed": i + 1, "group": nil})
	}
	matches := []map[string]any{
		{"id": "swiss-r1-m0", "stage": "swiss", "round": 1, "index": 0, "status": "scheduled", "a": view.Entries[0].ID, "b": view.Entries[1].ID},
		{"id": "swiss-r1-m1", "stage": "swiss", "round": 1, "index": 1, "status": "scheduled", "a": view.Entries[2].ID, "b": nil, "bye": true},
	}
	if code := admin.call("POST", path+"/draw", map[string]any{"entries": entries, "matches": matches}, &view); code != http.StatusOK || view.Status != "live" {
		t.Fatalf("draw = %d status=%s", code, view.Status)
	}
	if code := admin.call("POST", path+"/draw", map[string]any{"entries": entries, "matches": matches}, nil); code != http.StatusConflict {
		t.Errorf("second draw = %d", code)
	}
	if code := p1.call("POST", path+"/join", map[string]any{}, nil); code != http.StatusConflict {
		t.Errorf("joining after the draw = %d", code)
	}

	// Scores: only the admin, and only against the revision they saw.
	matches[0]["status"], matches[0]["winner"] = "completed", view.Entries[0].ID
	patch := map[string]any{"upsert": matches[:1], "remove": []string{}, "baseRevision": view.Revision}
	if code := p1.call("PATCH", path+"/matches", patch, nil); code != http.StatusForbidden {
		t.Errorf("player scoring = %d", code)
	}
	var after tv
	if code := admin.call("PATCH", path+"/matches", patch, &after); code != http.StatusOK || after.Revision != view.Revision+1 {
		t.Fatalf("score = %d revision %d→%d", code, view.Revision, after.Revision)
	}
	if code := admin.call("PATCH", path+"/matches", patch, nil); code != http.StatusConflict {
		t.Errorf("stale revision = %d, want 409", code)
	}

	// Only the creator can delete.
	if code := p1.call("DELETE", path, nil, nil); code != http.StatusForbidden {
		t.Errorf("player deleting = %d", code)
	}
	if code := admin.call("DELETE", path, nil, nil); code != http.StatusNoContent {
		t.Errorf("delete = %d", code)
	}
	if code := admin.call("GET", path, nil, nil); code != http.StatusNotFound {
		t.Errorf("after delete = %d", code)
	}
}
