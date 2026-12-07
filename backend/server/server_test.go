package server

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/anand1296/matchday/backend/auth"
	"github.com/anand1296/matchday/backend/store"
	"github.com/anand1296/matchday/catalog"
)

// newTestServer builds a server with no database: enough for routing, CSRF and validation paths
// that are rejected before any query runs. Database-backed flows live in integration_test.go.
func newTestServer(t *testing.T) *Server {
	t.Helper()
	srv, err := New(Config{}, nil)
	if err != nil {
		t.Fatal(err)
	}
	return srv
}

func do(h http.Handler, method, path, body string, headers map[string]string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func TestHealthIdentifiesMatchday(t *testing.T) {
	rec := do(newTestServer(t).Handler(), "GET", "/api/health", "", nil)
	if rec.Code != 200 || !strings.Contains(rec.Body.String(), `"app":"matchday"`) {
		t.Fatalf("health = %d %s", rec.Code, rec.Body)
	}
	if rec.Header().Get("X-Content-Type-Options") != "nosniff" {
		t.Error("security headers missing")
	}
}

func TestUnknownAPIPathIsJSON404(t *testing.T) {
	rec := do(newTestServer(t).Handler(), "GET", "/api/nope", "", nil)
	if rec.Code != 404 || !strings.Contains(rec.Header().Get("Content-Type"), "application/json") {
		t.Fatalf("got %d %q", rec.Code, rec.Header().Get("Content-Type"))
	}
}

func TestWritesNeedTheCSRFHeader(t *testing.T) {
	h := newTestServer(t).Handler()
	rec := do(h, "POST", "/api/auth/logout", "", nil)
	if rec.Code != http.StatusForbidden || !strings.Contains(rec.Body.String(), "csrf") {
		t.Fatalf("without header: %d %s", rec.Code, rec.Body)
	}
	rec = do(h, "POST", "/api/auth/logout", "", map[string]string{csrfHeader: "1"})
	if rec.Code != http.StatusNoContent {
		t.Fatalf("with header: %d %s", rec.Code, rec.Body)
	}
}

func TestProtectedRoutesRequireSignIn(t *testing.T) {
	h := newTestServer(t).Handler()
	for _, c := range []struct{ method, path string }{
		{"PATCH", "/api/me"},
		{"PUT", "/api/me/sports"},
		{"DELETE", "/api/me"},
		{"POST", "/api/sports"},
		{"POST", "/api/tournaments"},
		{"POST", "/api/tournaments/abc/join"},
		{"GET", "/api/tournaments/abc/candidates"},
		{"POST", "/api/tournaments/abc/players"},
		{"GET", "/api/people"},
		{"PUT", "/api/people/u-1/role"},
		{"PUT", "/api/me/password"},
		{"POST", "/api/people"},
		{"PUT", "/api/people/u-1/password"},
		{"PUT", "/api/people/u-1/username"},
		{"DELETE", "/api/people/u-1"},
	} {
		rec := do(h, c.method, c.path, `{}`, map[string]string{csrfHeader: "1"})
		if rec.Code != http.StatusUnauthorized {
			t.Errorf("%s %s = %d, want 401", c.method, c.path, rec.Code)
		}
	}
}

func TestSignUpRejectsBadIdentityBeforeTouchingTheDatabase(t *testing.T) {
	h := newTestServer(t).Handler()
	cases := map[string]string{
		"short username": `{"name":"Ana","username":"ab","dob":"1996-12-25","password":"correct horse","sports":[]}`,
		"future dob":     `{"name":"Ana","username":"ana_x","dob":"2999-01-01","password":"correct horse","sports":[]}`,
		"no name":        `{"name":" ","username":"ana_x","dob":"1996-12-25","password":"correct horse","sports":[]}`,
		"bad email":      `{"name":"Ana","username":"ana_x","dob":"1996-12-25","email":"nope","password":"correct horse","sports":[]}`,
		"short password": `{"name":"Ana","username":"ana_x","dob":"1996-12-25","password":"short","sports":[]}`,
		"bad json":       `{`,
	}
	for name, body := range cases {
		rec := do(h, "POST", "/api/auth/signup", body, map[string]string{csrfHeader: "1"})
		if rec.Code != http.StatusBadRequest {
			t.Errorf("%s: got %d %s", name, rec.Code, rec.Body)
		}
	}
}

func TestIdentityValidation(t *testing.T) {
	now := time.Date(2026, 12, 6, 0, 0, 0, 0, time.UTC)
	email := " ana@example.com "
	id, err := validateIdentity(identityInput{Name: " Ana ", Username: "@Ana_X", DOB: "1996-12-25", Email: &email}, now)
	if err != nil {
		t.Fatal(err)
	}
	if id.Name != "Ana" || id.Username != "ana_x" || id.Email == nil || *id.Email != "ana@example.com" || id.Phone != nil {
		t.Errorf("normalised wrongly: %+v", id)
	}
	if _, err := validateIdentity(identityInput{Name: "A", Username: "ana_x", DOB: "1996-02-30"}, now); err == nil {
		t.Error("an impossible date should be rejected")
	}
}

func TestRatingValidation(t *testing.T) {
	list, err := catalog.Builtin()
	if err != nil {
		t.Fatal(err)
	}
	sports := map[string]catalog.Sport{}
	for _, s := range list {
		sports[s.ID] = s
	}
	if _, aerr := validateRatings([]sportRating{{SportID: "chess", Rating: 7}}, sports); aerr != nil {
		t.Errorf("a plain rating should pass: %v", aerr)
	}
	if _, aerr := validateRatings([]sportRating{{SportID: "chess", Rating: 11}}, sports); aerr == nil {
		t.Error("11 is out of range")
	}
	if _, aerr := validateRatings([]sportRating{{SportID: "chess", Rating: 5}, {SportID: "chess", Rating: 6}}, sports); aerr == nil {
		t.Error("duplicates should be rejected")
	}
	if _, aerr := validateRatings([]sportRating{{SportID: "cricket", Rating: 5}}, sports); aerr == nil {
		t.Error("cricket needs per-skill ratings")
	}
	spec := "all-rounder"
	out, aerr := validateRatings([]sportRating{{SportID: "cricket", Specialization: &spec, Skills: map[string]int{"batting": 8, "bowling": 5}}}, sports)
	if aerr != nil {
		t.Fatalf("cricket: %v", aerr)
	}
	if out[0].Rating != 6.5 {
		t.Errorf("overall rating = %v, want 6.5", out[0].Rating)
	}
}

func TestLimiter(t *testing.T) {
	l := newLimiter(2, time.Minute)
	now := time.Now()
	if !l.allow("a", now) || !l.allow("a", now) {
		t.Fatal("first two attempts should pass")
	}
	if l.allow("a", now) {
		t.Fatal("third attempt should be blocked")
	}
	if !l.allow("b", now) {
		t.Fatal("other keys are independent")
	}
	if !l.allow("a", now.Add(2*time.Minute)) {
		t.Fatal("the window should reset")
	}
}

func TestTokensAreRandomAndHashedConsistently(t *testing.T) {
	a, ha, err := auth.NewToken()
	if err != nil {
		t.Fatal(err)
	}
	b, _, _ := auth.NewToken()
	if a == b || len(a) < 40 {
		t.Error("tokens should be long and unique")
	}
	if string(auth.Hash(a)) != string(ha) {
		t.Error("Hash must match the hash returned with the token")
	}
	if id := auth.ID("u", 10); !strings.HasPrefix(id, "u-") || len(id) != 12 {
		t.Errorf("id = %q", id)
	}
}

func TestSlugify(t *testing.T) {
	if got := slugify("  Pickle ball! "); got != "pickle-ball" {
		t.Errorf("slugify = %q", got)
	}
}

func TestRemovePlayerRenamesPairs(t *testing.T) {
	cfg := tournamentConfig{Kind: "double"}
	players, entries := removePlayer(cfg, nil, nil, "x")
	if len(players) != 0 || len(entries) != 0 {
		t.Error("removing from nothing is a no-op")
	}
}

func TestOnlyAdminsCanCreateTournaments(t *testing.T) {
	for role, want := range map[string]bool{"user": false, "admin": true, "superadmin": true, "": false} {
		if got := store.CanCreateTournaments(role); got != want {
			t.Errorf("CanCreateTournaments(%q) = %v, want %v", role, got, want)
		}
	}
}

func TestSuperadminComesFromConfig(t *testing.T) {
	srv, err := New(Config{SuperadminUsername: "boss"}, nil)
	if err != nil {
		t.Fatal(err)
	}
	if srv.roleFor("boss") != store.RoleSuperadmin || srv.roleFor("someone") != store.RoleUser {
		t.Error("only the configured username becomes superadmin")
	}
	if none := newTestServer(t); none.roleFor("boss") != store.RoleUser {
		t.Error("with no SUPERADMIN_USERNAME nobody is superadmin")
	}
}

func TestPasswordRules(t *testing.T) {
	for pw, ok := range map[string]bool{"short": false, "12345678": true, "ana_x_ana": true, "Ana_X": false, "": false} {
		if got := passwordProblem(pw, "ana_x") == ""; got != ok {
			t.Errorf("passwordProblem(%q) ok=%v, want %v", pw, got, ok)
		}
	}
}

func TestPlayerProfileChecks(t *testing.T) {
	list, err := catalog.Builtin()
	if err != nil {
		t.Fatal(err)
	}
	var cricket, chess catalog.Sport
	for _, s := range list {
		switch s.ID {
		case "cricket":
			cricket = s
		case "chess":
			chess = s
		}
	}
	role := func(s string) *string { return &s }
	cases := []struct {
		name  string
		sport catalog.Sport
		p     store.Player
		ok    bool
		want  float64
	}{
		{"role and both skills", cricket, store.Player{Name: "A", Specialization: role("all-rounder"), Skills: map[string]int{"batting": 7, "bowling": 6}}, true, 6.5},
		{"role only", cricket, store.Player{Name: "A", Specialization: role("bowler")}, true, 0},
		{"unknown role", cricket, store.Player{Name: "A", Specialization: role("goalkeeper")}, false, 0},
		{"missing skill", cricket, store.Player{Name: "A", Skills: map[string]int{"batting": 7}}, false, 0},
		{"extra skill", cricket, store.Player{Name: "A", Skills: map[string]int{"batting": 7, "bowling": 6, "fielding": 9}}, false, 0},
		{"skill out of range", cricket, store.Player{Name: "A", Skills: map[string]int{"batting": 0, "bowling": 6}}, false, 0},
		{"skills on a sport without them", chess, store.Player{Name: "A", Skills: map[string]int{"tactics": 6}}, false, 0},
	}
	for _, c := range cases {
		p := c.p
		aerr := cleanPlayerProfile(&p, c.sport)
		if (aerr == nil) != c.ok {
			t.Errorf("%s: ok=%v, want %v (%v)", c.name, aerr == nil, c.ok, aerr)
		}
		if c.want != 0 && (p.Rating == nil || *p.Rating != c.want) {
			t.Errorf("%s: rating %v, want %v", c.name, p.Rating, c.want)
		}
	}
}
