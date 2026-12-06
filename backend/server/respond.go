package server

import (
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"

	"github.com/anand1296/matchday/backend/store"
)

// apiError is an error with an HTTP status and a stable code the web app can switch on.
type apiError struct {
	Status  int
	Code    string
	Message string
}

func (e *apiError) Error() string { return e.Message }

func newErr(status int, code, message string) *apiError {
	return &apiError{Status: status, Code: code, Message: message}
}

var (
	errSignedOut = newErr(http.StatusUnauthorized, "signed_out", "Please sign in first.")
	errForbidden = newErr(http.StatusForbidden, "forbidden", "Only the organisers of this tournament can do that.")
	errNotFound  = newErr(http.StatusNotFound, "not_found", "Tournament not found.")
)

func invalid(message string) *apiError { return newErr(http.StatusBadRequest, "invalid", message) }

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	if v == nil {
		return
	}
	if err := json.NewEncoder(w).Encode(v); err != nil {
		slog.Error("write response", "err", err)
	}
}

func writeNoContent(w http.ResponseWriter) { w.WriteHeader(http.StatusNoContent) }

func writeError(w http.ResponseWriter, r *http.Request, err error) {
	var ae *apiError
	switch {
	case errors.As(err, &ae):
	case errors.Is(err, store.ErrNotFound):
		ae = errNotFound
	case errors.Is(err, store.ErrConflict):
		ae = newErr(http.StatusConflict, "conflict", "That conflicts with the current data. Reload and try again.")
	default:
		slog.Error("request failed", "method", r.Method, "path", r.URL.Path, "err", err)
		ae = newErr(http.StatusInternalServerError, "internal", "Something went wrong on our side. Please try again.")
	}
	writeJSON(w, ae.Status, map[string]any{"error": map[string]string{"code": ae.Code, "message": ae.Message}})
}

// decode reads a JSON body with a size cap, rejecting unknown trailing data.
func decode(w http.ResponseWriter, r *http.Request, limit int64, v any) error {
	r.Body = http.MaxBytesReader(w, r.Body, limit)
	dec := json.NewDecoder(r.Body)
	if err := dec.Decode(v); err != nil {
		var tooBig *http.MaxBytesError
		if errors.As(err, &tooBig) {
			return newErr(http.StatusRequestEntityTooLarge, "too_large", "That request is too large.")
		}
		if errors.Is(err, io.EOF) {
			return invalid("The request body is empty.")
		}
		return invalid("The request body isn't valid JSON.")
	}
	if dec.More() {
		return invalid("The request body has extra data after the JSON.")
	}
	return nil
}

const (
	smallBody = 64 << 10
	bigBody   = 4 << 20
)
