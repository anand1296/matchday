-- A tournament player's role and per-skill ratings for sports that have them (cricket: batter,
-- bowler, all-rounder, keeper; batting and bowling 1-10), so teams can be balanced by role.
ALTER TABLE players
    ADD COLUMN specialization text CHECK (specialization IS NULL OR char_length(specialization) BETWEEN 1 AND 40),
    ADD COLUMN skills jsonb;
