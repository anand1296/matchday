// Package server is Matchday's HTTP API: routing, middleware and handlers.
package server

import (
	"errors"
	"os"
	"strconv"
	"strings"
	"time"
)

// Config is read from the environment (see .env.example).
type Config struct {
	Addr         string
	DatabaseURL  string
	SessionTTL   time.Duration
	TrustProxy   bool   // believe X-Forwarded-For / X-Forwarded-Proto (true on Vercel)
	StaticDir    string // when set, the server also serves the built web app
	AutoMigrate  bool
	LoginPerHour int // sign-in attempts allowed per client address per hour
	// SuperadminUsername is the one account that runs the site: it can create tournaments and grant
	// admin to others. It is promoted when that username signs up or signs in. Empty means no
	// superadmin, so nobody can create tournaments until it is set.
	SuperadminUsername string
}

// ConfigFromEnv reads and validates the configuration.
func ConfigFromEnv() (Config, error) {
	cfg := Config{
		Addr:               env("ADDR", ":8080"),
		DatabaseURL:        os.Getenv("DATABASE_URL"),
		SessionTTL:         time.Duration(envInt("SESSION_DAYS", 30)) * 24 * time.Hour,
		TrustProxy:         envBool("TRUST_PROXY", os.Getenv("VERCEL") != ""),
		StaticDir:          os.Getenv("STATIC_DIR"),
		AutoMigrate:        envBool("AUTO_MIGRATE", true),
		LoginPerHour:       envInt("LOGIN_PER_HOUR", 30),
		SuperadminUsername: strings.TrimPrefix(strings.ToLower(strings.TrimSpace(os.Getenv("SUPERADMIN_USERNAME"))), "@"),
	}
	if cfg.DatabaseURL == "" {
		return cfg, errors.New("DATABASE_URL is not set")
	}
	return cfg, nil
}

func env(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

func envInt(key string, fallback int) int {
	if v, err := strconv.Atoi(os.Getenv(key)); err == nil && v > 0 {
		return v
	}
	return fallback
}

func envBool(key string, fallback bool) bool {
	if v, err := strconv.ParseBool(os.Getenv(key)); err == nil {
		return v
	}
	return fallback
}
