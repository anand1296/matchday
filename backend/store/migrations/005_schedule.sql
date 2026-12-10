-- When and where a tournament is played. Both times are optional; an end needs a start after it.
ALTER TABLE tournaments
    ADD COLUMN starts_at timestamptz,
    ADD COLUMN ends_at timestamptz,
    ADD COLUMN venue text NOT NULL DEFAULT '' CHECK (char_length(venue) <= 120),
    ADD CONSTRAINT tournaments_schedule_order CHECK (ends_at IS NULL OR (starts_at IS NOT NULL AND ends_at > starts_at));
