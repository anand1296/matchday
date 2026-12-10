package store

import (
	"context"
	"fmt"
	"net/url"
	"os"
	"sync"
	"testing"
	"time"
)

// Several serverless instances starting at once (a fresh deploy) must all start: one applies the
// migrations, the rest wait and find nothing left to do. Runs in a fresh schema of the test database.
func TestMigrateFromManyInstancesAtOnce(t *testing.T) {
	base := os.Getenv("TEST_DATABASE_URL")
	if base == "" {
		t.Skip("TEST_DATABASE_URL not set")
	}
	ctx := context.Background()
	admin, err := Open(ctx, base)
	if err != nil {
		t.Fatal(err)
	}
	defer admin.Close()
	schema := fmt.Sprintf("migtest_%d", time.Now().UnixNano())
	if _, err := admin.DB().ExecContext(ctx, `CREATE SCHEMA `+schema); err != nil {
		t.Fatal(err)
	}
	defer func() { _, _ = admin.DB().ExecContext(ctx, `DROP SCHEMA `+schema+` CASCADE`) }()

	u, err := url.Parse(base)
	if err != nil {
		t.Fatal(err)
	}
	q := u.Query()
	q.Set("search_path", schema)
	u.RawQuery = q.Encode()

	const instances = 6
	var wg sync.WaitGroup
	errs := make([]error, instances)
	for i := 0; i < instances; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			st, err := Open(ctx, u.String())
			if err != nil {
				errs[i] = err
				return
			}
			defer st.Close()
			errs[i] = st.Migrate(ctx)
		}(i)
	}
	wg.Wait()
	for i, err := range errs {
		if err != nil {
			t.Errorf("instance %d failed to start: %v", i, err)
		}
	}
	var applied, files int
	if err := admin.DB().QueryRowContext(ctx, `SELECT count(*) FROM `+schema+`.schema_migrations`).Scan(&applied); err != nil {
		t.Fatal(err)
	}
	names, _ := migrationFiles.ReadDir("migrations")
	files = len(names)
	if applied != files {
		t.Errorf("%d migrations recorded, want %d (each exactly once)", applied, files)
	}
	var held int
	if err := admin.DB().QueryRowContext(ctx, `SELECT count(*) FROM pg_locks WHERE locktype = 'advisory' AND objid = $1`, advisoryLockKey).Scan(&held); err != nil {
		t.Fatal(err)
	}
	if held != 0 {
		t.Errorf("%d advisory locks still held after start-up", held)
	}
}
