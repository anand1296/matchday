// Package handler is Vercel's serverless entry point; all the logic lives in backend/server.
package handler

import (
	"net/http"

	"github.com/anand1296/matchday/backend/server"
)

// Handler serves every /api request (see vercel.json for the rewrite).
func Handler(w http.ResponseWriter, r *http.Request) {
	server.Vercel(w, r)
}
