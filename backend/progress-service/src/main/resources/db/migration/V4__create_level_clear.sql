CREATE TABLE level_clear (
    account_id uuid NOT NULL REFERENCES account(id) ON DELETE CASCADE,
    level_id text NOT NULL,
    level_version integer NOT NULL,
    first_cleared_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (account_id, level_id),
    FOREIGN KEY (level_id, level_version) REFERENCES level(level_id, version)
);
