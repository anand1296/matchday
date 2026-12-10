package server

import (
	"context"
	"log/slog"
	"net/http"
	"sync"
	"time"
)

var (
	vercelMu       sync.Mutex
	vercelHandler  http.Handler
	vercelErr      error
	vercelFailedAt time.Time
)

// retryStartAfter spaces out start-up attempts after a failure, so a database outage isn't hammered.
const retryStartAfter = 3 * time.Second

// vercelServer builds the server once per instance. A failed start (database briefly unreachable,
// another instance mid-migration) is retried on a later request rather than remembered forever:
// remembering it left an instance answering "unavailable" until Vercel happened to recycle it.
func vercelServer() (http.Handler, error) {
	vercelMu.Lock()
	defer vercelMu.Unlock()
	if vercelHandler != nil {
		return vercelHandler, nil
	}
	if vercelErr != nil && time.Since(vercelFailedAt) < retryStartAfter {
		return nil, vercelErr
	}
	cfg, err := ConfigFromEnv()
	if err == nil {
		cfg.StaticDir = "" // Vercel serves the web app itself
		var srv *Server
		if srv, err = Build(context.Background(), cfg); err == nil {
			vercelHandler, vercelErr = srv.Handler(), nil
			return vercelHandler, nil
		}
	}
	vercelErr, vercelFailedAt = err, time.Now()
	slog.Error("server failed to start", "err", err)
	return nil, err
}

// Vercel is the entry point for Vercel's Go runtime (api/index.go). vercel.json rewrites
// /api/:path* to /api/index?__route=:path*, so the original path is restored here before routing.
func Vercel(w http.ResponseWriter, r *http.Request) {
	handler, err := vercelServer()
	if err != nil {
		writeError(w, r, newErr(http.StatusServiceUnavailable, "unavailable", "The service isn't available right now."))
		return
	}
	if route := r.URL.Query().Get("__route"); route != "" || r.URL.Path == "/api/index" {
		q := r.URL.Query()
		q.Del("__route")
		r2 := r.Clone(r.Context())
		r2.URL.Path = "/api/" + route
		r2.URL.RawQuery = q.Encode()
		r = r2
	}
	handler.ServeHTTP(w, r)
}
