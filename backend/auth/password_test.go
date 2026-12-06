package auth

import "testing"

func TestPasswordRoundTrip(t *testing.T) {
	hash, err := hashPassword("correct horse battery", 1000)
	if err != nil {
		t.Fatal(err)
	}
	if !CheckPassword("correct horse battery", hash) {
		t.Error("right password rejected")
	}
	for _, bad := range []string{"correct horse batter", "", "CORRECT HORSE BATTERY"} {
		if CheckPassword(bad, hash) {
			t.Errorf("%q accepted", bad)
		}
	}
	other, _ := hashPassword("correct horse battery", 1000)
	if other == hash {
		t.Error("same password must get a different salt")
	}
	for _, junk := range []string{"", "x", "pbkdf2-sha256$0$aa$bb", "pbkdf2-sha256$1000$!!$!!", "md5$1$a$b"} {
		if CheckPassword("anything", junk) {
			t.Errorf("malformed hash %q accepted", junk)
		}
	}
}

func TestHashIsFullStrength(t *testing.T) {
	if PasswordIterations < 600_000 {
		t.Error("work factor below the OWASP minimum")
	}
}
