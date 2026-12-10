package server

import (
	"fmt"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/anand1296/matchday/backend/store"
)

// defaultEventLength books a tournament that has a start but no end for an hour.
const defaultEventLength = time.Hour

// calendar serves the tournament as an .ics file, so "Add to calendar" works on phones (which open
// calendar files from a real URL most reliably). Public, like the tournament page.
func (s *Server) calendar(w http.ResponseWriter, r *http.Request) error {
	t, err := store.LoadTournament(r.Context(), s.store.DB(), r.PathValue("id"), false)
	if err != nil {
		return err
	}
	if t.StartsAt == nil {
		return newErr(http.StatusNotFound, "not_found", "This tournament doesn't have a start time yet.")
	}
	sports, err := s.allSports(r.Context(), s.store.DB())
	if err != nil {
		return err
	}
	sportName := "Tournament"
	if sp, ok := sports[t.SportID]; ok {
		sportName = sp.Name
	}
	link := publicOrigin(r) + "/t/" + url.PathEscape(t.ID)
	body := icsFor(t, sportName+" tournament on Matchday", link, s.now())
	name := fileSafe.ReplaceAllString(t.Name, "-")
	name = strings.Trim(name, "-")
	if name == "" {
		name = "tournament"
	}
	w.Header().Set("Content-Type", "text/calendar; charset=utf-8")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s.ics"; filename*=UTF-8''%s.ics`, asciiOnly(name), url.PathEscape(name)))
	w.Header().Set("Cache-Control", "no-store")
	_, _ = w.Write([]byte(body))
	return nil
}

var fileSafe = regexp.MustCompile(`[^\p{L}\p{N}]+`)

func asciiOnly(s string) string {
	var b strings.Builder
	for _, r := range s {
		if r < 128 {
			b.WriteRune(r)
		}
	}
	if b.Len() == 0 {
		return "tournament"
	}
	return b.String()
}

// publicOrigin is the site's address as the visitor sees it (behind Vercel's proxy too).
func publicOrigin(r *http.Request) string {
	scheme := "https"
	if proto := r.Header.Get("X-Forwarded-Proto"); proto == "http" || proto == "https" {
		scheme = proto
	} else if r.TLS == nil && (strings.HasPrefix(r.Host, "localhost") || strings.HasPrefix(r.Host, "127.0.0.1")) {
		scheme = "http"
	}
	host := r.Header.Get("X-Forwarded-Host")
	if host == "" {
		host = r.Host
	}
	return scheme + "://" + host
}

func icsTime(t time.Time) string { return t.UTC().Format("20060102T150405Z") }

var icsEscaper = strings.NewReplacer(`\`, `\\`, ";", `\;`, ",", `\,`, "\r\n", `\n`, "\n", `\n`)

// foldICS splits lines longer than 75 octets (RFC 5545), never inside a UTF-8 character.
func foldICS(line string) string {
	if len(line) <= 75 {
		return line
	}
	var out []string
	for len(line) > 0 {
		limit := 75
		if len(out) > 0 {
			limit = 74
		}
		if len(line) <= limit {
			out = append(out, line)
			break
		}
		cut := limit
		for cut > 0 && !utf8.RuneStart(line[cut]) {
			cut--
		}
		out = append(out, line[:cut])
		line = line[cut:]
	}
	return strings.Join(out, "\r\n ")
}

// icsFor builds a one-event calendar file for a tournament with a start time.
func icsFor(t *store.Tournament, summary, link string, now time.Time) string {
	start := *t.StartsAt
	end := start.Add(defaultEventLength)
	if t.EndsAt != nil {
		end = *t.EndsAt
	}
	lines := []string{
		"BEGIN:VCALENDAR",
		"VERSION:2.0",
		"PRODID:-//Matchday//Tournaments//EN",
		"CALSCALE:GREGORIAN",
		"METHOD:PUBLISH",
		"BEGIN:VEVENT",
		"UID:" + t.ID + "@matchday",
		"DTSTAMP:" + icsTime(now),
		"DTSTART:" + icsTime(start),
		"DTEND:" + icsTime(end),
		"SUMMARY:" + icsEscaper.Replace(t.Name),
	}
	if t.Venue != "" {
		lines = append(lines, "LOCATION:"+icsEscaper.Replace(t.Venue))
	}
	lines = append(lines,
		"DESCRIPTION:"+icsEscaper.Replace(summary+"\n"+link),
		"URL:"+link,
		"END:VEVENT",
		"END:VCALENDAR",
	)
	for i, l := range lines {
		lines[i] = foldICS(l)
	}
	return strings.Join(lines, "\r\n") + "\r\n"
}
