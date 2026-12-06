package server

import (
	"context"
	"log/slog"
	"net/http"
	"sync"
)

var (
	vercelOnce    sync.Once
	vercelHandler http.Handler
	vercelErr     error
)

// Vercel is the entry point for Vercel's Go runtime (api/index.go). It builds the server once per
// instance. vercel.json rewrites /api/:path* to /api/index?__route=:path*, so the original path is
// restored here before routing.
func Vercel(w http.ResponseWriter, r *http.Request) {
	vercelOnce.Do(func() {
		cfg, err := ConfigFromEnv()
		if err != nil {
			vercelErr = err
			return
		}
		cfg.StaticDir = "" // Vercel serves the web app itself
		srv, err := Build(context.Background(), cfg)
		if err != nil {
			vercelErr = err
			return
		}
		vercelHandler = srv.Handler()
	})
	if vercelErr != nil {
		slog.Error("server failed to start", "err", vercelErr)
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
	vercelHandler.ServeHTTP(w, r)
}
