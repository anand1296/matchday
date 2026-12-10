package server

import (
	"net/http/httptest"
	"strings"
	"testing"
	"time"
	"unicode/utf8"

	"github.com/anand1296/matchday/backend/store"
)

func TestCalendarFile(t *testing.T) {
	ist := time.FixedZone("IST", 5*3600+1800)
	start := time.Date(2026, 12, 11, 16, 0, 0, 0, ist)
	end := start.Add(time.Hour)
	tour := &store.Tournament{ID: "abc123", Name: "Table tennis Open; doubles, fun", StartsAt: &start, EndsAt: &end, Venue: "Club hall, Table 3"}
	ics := icsFor(tour, "Table tennis tournament on Matchday", "https://matchday-v1.vercel.app/t/abc123", time.Date(2026, 12, 10, 0, 0, 0, 0, time.UTC))
	for _, want := range []string{
		"BEGIN:VCALENDAR\r\n", "DTSTART:20261211T103000Z\r\n", "DTEND:20261211T113000Z\r\n",
		`SUMMARY:Table tennis Open\; doubles\, fun`, `LOCATION:Club hall\, Table 3`, "UID:abc123@matchday", "END:VCALENDAR\r\n",
	} {
		if !strings.Contains(ics, want) {
			t.Errorf("missing %q in:\n%s", want, ics)
		}
	}
	for _, line := range strings.Split(ics, "\r\n") {
		if len(line) > 75 {
			t.Errorf("line longer than 75 octets: %q", line)
		}
	}

	tour.EndsAt = nil
	if ics := icsFor(tour, "x", "https://x/t/abc123", time.Now()); !strings.Contains(ics, "DTEND:20261211T113000Z") {
		t.Error("a start without an end should be booked for an hour")
	}
}

func TestFoldKeepsCharactersWhole(t *testing.T) {
	long := "SUMMARY:" + strings.Repeat("टेबल टेनिस ", 12)
	folded := foldICS(long)
	if strings.ReplaceAll(folded, "\r\n ", "") != long {
		t.Error("unfolding doesn't give back the original line")
	}
	for _, part := range strings.Split(folded, "\r\n") {
		if len(part) > 75 || !utf8.ValidString(part) {
			t.Errorf("bad folded part %q", part)
		}
	}
}

func TestPublicOrigin(t *testing.T) {
	r := httptest.NewRequest("GET", "/api/tournaments/x/calendar.ics", nil)
	r.Host = "matchday-v1.vercel.app"
	r.Header.Set("X-Forwarded-Proto", "https")
	if got := publicOrigin(r); got != "https://matchday-v1.vercel.app" {
		t.Errorf("got %q", got)
	}
	local := httptest.NewRequest("GET", "/", nil)
	local.Host = "localhost:8080"
	if got := publicOrigin(local); got != "http://localhost:8080" {
		t.Errorf("got %q", got)
	}
}

func TestScheduleRules(t *testing.T) {
	at := func(h int) *time.Time { v := time.Date(2026, 12, 11, h, 0, 0, 0, time.UTC); return &v }
	deadline := *at(6)
	cases := []struct {
		name         string
		start, end   *time.Time
		deadline     time.Time
		open, wantOK bool
	}{
		{"nothing set", nil, nil, deadline, true, true},
		{"start only", at(10), nil, deadline, true, true},
		{"start and end", at(10), at(11), deadline, true, true},
		{"end without start", nil, at(11), deadline, true, false},
		{"end before start", at(11), at(10), deadline, true, false},
		{"end equals start", at(10), at(10), deadline, true, false},
		{"longer than a month", at(10), func() *time.Time { v := at(10).Add(32 * 24 * time.Hour); return &v }(), deadline, true, false},
		{"registration closes after the start", at(5), nil, deadline, true, false},
		{"…but that's fine once registration is closed", at(5), nil, deadline, false, true},
	}
	for _, c := range cases {
		if got := scheduleProblem(c.start, c.end, c.deadline, c.open) == nil; got != c.wantOK {
			t.Errorf("%s: ok=%v, want %v", c.name, got, c.wantOK)
		}
	}
}
