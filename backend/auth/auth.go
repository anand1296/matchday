// Package auth holds session-token helpers.
package auth

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"fmt"
)

// NewToken returns a random session token for the cookie and its SHA-256 hash for the database.
// Only the hash is stored, so a leaked database can't be replayed as live sessions.
func NewToken() (token string, hash []byte, err error) {
	b := make([]byte, 32)
	if _, err = rand.Read(b); err != nil {
		return "", nil, fmt.Errorf("auth: random: %w", err)
	}
	token = base64.RawURLEncoding.EncodeToString(b)
	return token, Hash(token), nil
}

// Hash is the stored form of a token.
func Hash(token string) []byte {
	sum := sha256.Sum256([]byte(token))
	return sum[:]
}

const idAlphabet = "abcdefghjkmnpqrstuvwxyz23456789"

// ID returns a short random identifier such as "k3m9xq", with a prefix when given ("u-k3m9xq4a").
func ID(prefix string, length int) string {
	b := make([]byte, length)
	_, _ = rand.Read(b)
	out := make([]byte, length)
	for i, v := range b {
		out[i] = idAlphabet[int(v)%len(idAlphabet)]
	}
	if prefix == "" {
		return string(out)
	}
	return prefix + "-" + string(out)
}
