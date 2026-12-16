CREATE TABLE processed_event (
    consumer text NOT NULL,
    event_id uuid NOT NULL,
    PRIMARY KEY (consumer, event_id)
);

CREATE TABLE level_stats (
    level_id text NOT NULL,
    level_version integer NOT NULL CHECK (level_version > 0),
    completed_runs bigint NOT NULL CHECK (completed_runs > 0),
    PRIMARY KEY (level_id, level_version)
);
