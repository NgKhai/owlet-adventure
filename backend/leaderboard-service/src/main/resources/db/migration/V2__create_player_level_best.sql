CREATE TABLE player_level_best (
    level_id text NOT NULL,
    level_version integer NOT NULL CHECK (level_version > 0),
    account_id uuid NOT NULL,
    best_duration_ms bigint NOT NULL CHECK (best_duration_ms >= 0),
    PRIMARY KEY (level_id, level_version, account_id)
);
