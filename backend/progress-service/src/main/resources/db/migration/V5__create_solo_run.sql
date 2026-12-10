CREATE TABLE solo_run (
    account_id uuid NOT NULL REFERENCES account(id) ON DELETE CASCADE,
    run_id uuid NOT NULL,
    level_id text NOT NULL,
    level_version integer NOT NULL,
    duration_ms bigint NOT NULL CHECK (duration_ms >= 0),
    received_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (account_id, run_id),
    FOREIGN KEY (level_id, level_version) REFERENCES level(level_id, version)
);
