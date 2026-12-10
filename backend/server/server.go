package server

import (
	"context"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/anand1296/matchday/backend/store"
	"github.com/anand1296/matchday/catalog"
)

// Server wires the store to HTTP.
type Server struct {
	cfg     Config
	store   *store.Store
	builtin map[string]catalog.Sport
	logins  *limiter
	signups *limiter
	now     func() time.Time
}

// New builds a server around an open store.
func New(cfg Config, st *store.Store) (*Server, error) {
	list, err := catalog.Builtin()
	if err != nil {
		return nil, err
	}
	builtin := make(map[string]catalog.Sport, len(list))
	for _, s := range list {
		builtin[s.ID] = s
	}
	if cfg.SessionTTL <= 0 {
		cfg.SessionTTL = 30 * 24 * time.Hour
	}
	if cfg.LoginPerHour <= 0 {
		cfg.LoginPerHour = 30
	}
	return &Server{
		cfg:     cfg,
		store:   st,
		builtin: builtin,
		logins:  newLimiter(cfg.LoginPerHour, time.Hour),
		signups: newLimiter(10, time.Hour),
		now:     time.Now,
	}, nil
}

// Build opens the database, migrates when asked and returns a ready server.
func Build(ctx context.Context, cfg Config) (*Server, error) {
	st, err := store.Open(ctx, cfg.DatabaseURL)
	if err != nil {
		return nil, err
	}
	if cfg.AutoMigrate {
		if err := st.Migrate(ctx); err != nil {
			_ = st.Close()
			return nil, err
		}
	}
	srv, err := New(cfg, st)
	if err != nil {
		_ = st.Close()
		return nil, err
	}
	return srv, nil
}

// Close releases the database.
func (s *Server) Close() error { return s.store.Close() }

// Handler returns the full HTTP handler: the API under /api and, when StaticDir is set, the web app.
func (s *Server) Handler() http.Handler {
	mux := http.NewServeMux()
	api := s.apiRoutes()
	mux.Handle("/api/", http.StripPrefix("/api", api))
	if s.cfg.StaticDir != "" {
		mux.Handle("/", staticSite(s.cfg.StaticDir))
	}
	return chain(mux, recoverer, securityHeaders, accessLog)
}

func (s *Server) apiRoutes() http.Handler {
	mux := http.NewServeMux()
	route := func(pattern string, h func(http.ResponseWriter, *http.Request) error) {
		mux.HandleFunc(pattern, func(w http.ResponseWriter, r *http.Request) {
			if err := h(w, r); err != nil {
				writeError(w, r, err)
			}
		})
	}

	mux.HandleFunc("GET /health", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "app": "matchday"})
	})
	route("GET /bootstrap", s.bootstrap)

	route("POST /auth/signup", s.signUp)
	route("POST /auth/login", s.logIn)
	route("POST /auth/logout", s.logOut)
	route("PATCH /me", s.updateProfile)
	route("PUT /me/sports", s.saveSports)
	route("DELETE /me", s.deleteAccount)
	route("PUT /me/password", s.changePassword)
	route("GET /people", s.listPeople)
	route("POST /people", s.createPerson)
	route("PUT /people/{userId}/role", s.setRole)
	route("PUT /people/{userId}/password", s.resetPassword)
	route("PUT /people/{userId}/username", s.renamePerson)
	route("DELETE /people/{userId}", s.deletePerson)

	route("POST /sports", s.createSport)
	route("DELETE /sports/{id}", s.deleteSport)

	route("GET /tournaments", s.listTournaments)
	route("POST /tournaments", s.createTournament)
	route("GET /tournaments/{id}", s.getTournament)
	route("GET /tournaments/{id}/calendar.ics", s.calendar)
	route("PATCH /tournaments/{id}", s.updateTournament)
	route("DELETE /tournaments/{id}", s.deleteTournament)
	route("POST /tournaments/{id}/admins", s.addAdmin)
	route("DELETE /tournaments/{id}/admins/{userId}", s.removeAdmin)
	route("POST /tournaments/{id}/join", s.join)
	route("DELETE /tournaments/{id}/join", s.withdraw)
	route("PUT /tournaments/{id}/roster", s.saveRoster)
	route("GET /tournaments/{id}/candidates", s.candidates)
	route("POST /tournaments/{id}/players", s.addPlayers)
	route("POST /tournaments/{id}/draw", s.startDraw)
	route("PATCH /tournaments/{id}/matches", s.saveMatches)

	// Unknown API paths answer in JSON (the web app probes /api/health to detect a server).
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		writeError(w, r, newErr(http.StatusNotFound, "not_found", "No such endpoint."))
	})
	return chain(mux, s.csrfAndSession()...)
}

func (s *Server) csrfAndSession() []func(http.Handler) http.Handler {
	return []func(http.Handler) http.Handler{csrf, s.session}
}

// staticSite serves the built web app, falling back to index.html for unknown paths.
func staticSite(dir string) http.Handler {
	files := http.FileServer(http.Dir(dir))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		path := filepath.Join(dir, filepath.Clean("/"+r.URL.Path))
		if info, err := os.Stat(path); err != nil || info.IsDir() {
			if !strings.HasPrefix(r.URL.Path, "/assets/") {
				http.ServeFile(w, r, filepath.Join(dir, "index.html"))
				return
			}
		}
		if strings.HasPrefix(r.URL.Path, "/assets/") {
			w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		}
		files.ServeHTTP(w, r)
	})
}

// requireUser returns the signed-in user or the standard 401.
func requireUser(r *http.Request) (*store.User, error) {
	if u := userFrom(r.Context()); u != nil {
		return u, nil
	}
	return nil, errSignedOut
}

// allSports is the built-in catalog plus every custom game, keyed by id.
func (s *Server) allSports(ctx context.Context, q store.DBTX) (map[string]catalog.Sport, error) {
	out := make(map[string]catalog.Sport, len(s.builtin)+4)
	for id, sport := range s.builtin {
		out[id] = sport
	}
	custom, err := store.ListCustomSports(ctx, q)
	if err != nil {
		return nil, err
	}
	for _, c := range custom {
		sport, err := catalog.ParseSport(c.Def)
		if err != nil {
			return nil, fmt.Errorf("custom sport %s: %w", c.ID, err)
		}
		out[c.ID] = sport
	}
	return out, nil
}
