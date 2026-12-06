-- Matchday schema, version 1.
-- Principles: ids are short text keys the client can put in URLs; every table that belongs to a
-- tournament cascades from it; matches keep the engine's full document in `data` (the browser
-- engine is authoritative) next to a few indexed columns for listing and conflict checks.

CREATE TABLE users (
    id          text PRIMARY KEY,
    username    text NOT NULL UNIQUE CHECK (username ~ '^[a-z0-9_.-]{3,24}$'),
    name        text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
    dob         date NOT NULL,
    email       text,
    phone       text,
    sports      jsonb NOT NULL DEFAULT '[]'::jsonb,   -- [{sportId, rating, specialization, skills}]
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
    token_hash  bytea PRIMARY KEY,                    -- SHA-256 of the cookie value; the token itself is never stored
    user_id     text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at  timestamptz NOT NULL DEFAULT now(),
    expires_at  timestamptz NOT NULL
);
CREATE INDEX sessions_user_idx ON sessions (user_id);
CREATE INDEX sessions_expiry_idx ON sessions (expires_at);

CREATE TABLE custom_sports (
    id          text PRIMARY KEY CHECK (id LIKE 'custom-%'),
    name        text NOT NULL,
    created_by  text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    def         jsonb NOT NULL,                       -- the full SportDef the browser renders
    created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX custom_sports_name_idx ON custom_sports (lower(name));

CREATE TABLE tournaments (
    id                     text PRIMARY KEY,
    name                   text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
    sport_id               text NOT NULL,
    owner_id               text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status                 text NOT NULL DEFAULT 'registration' CHECK (status IN ('registration', 'live', 'completed')),
    config                 jsonb NOT NULL,
    registration_deadline  timestamptz NOT NULL,
    max_entries            integer CHECK (max_entries IS NULL OR max_entries BETWEEN 2 AND 256),
    description            text NOT NULL DEFAULT '',
    revision               integer NOT NULL DEFAULT 1,  -- optimistic concurrency: bumped on every write
    created_at             timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX tournaments_owner_idx ON tournaments (owner_id);
CREATE INDEX tournaments_created_idx ON tournaments (created_at DESC);

CREATE TABLE tournament_admins (
    tournament_id  text NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
    user_id        text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (tournament_id, user_id)
);

CREATE TABLE players (
    id             text PRIMARY KEY,
    tournament_id  text NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
    user_id        text REFERENCES users(id) ON DELETE SET NULL,   -- null for guests added by an organiser
    username       text,
    name           text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
    rating         numeric(4,1) CHECK (rating IS NULL OR rating BETWEEN 1 AND 10),
    joined_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX players_tournament_idx ON players (tournament_id);
CREATE UNIQUE INDEX players_one_per_user_idx ON players (tournament_id, user_id) WHERE user_id IS NOT NULL;

CREATE TABLE entries (
    id             text PRIMARY KEY,
    tournament_id  text NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
    name           text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
    seed           integer,
    grp            text,
    position       integer NOT NULL DEFAULT 0
);
CREATE INDEX entries_tournament_idx ON entries (tournament_id, position);

CREATE TABLE entry_players (
    entry_id    text NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
    player_id   text NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    position    integer NOT NULL DEFAULT 0,
    PRIMARY KEY (entry_id, player_id),
    UNIQUE (player_id)                                           -- a player is in at most one team/pair
);

CREATE TABLE matches (
    id             text PRIMARY KEY,
    tournament_id  text NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
    stage          text NOT NULL,
    round          integer NOT NULL,
    idx            integer NOT NULL,
    status         text NOT NULL,
    data           jsonb NOT NULL
);
CREATE INDEX matches_tournament_idx ON matches (tournament_id, stage, round, idx);
