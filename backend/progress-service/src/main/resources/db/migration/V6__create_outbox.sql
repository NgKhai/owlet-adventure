CREATE TABLE outbox (
    event_id uuid PRIMARY KEY,
    account_id uuid NOT NULL,
    run_id uuid NOT NULL,
    event_type text NOT NULL,
    payload jsonb NOT NULL,
    created_at timestamptz NOT NULL,
    published_at timestamptz,
    UNIQUE (account_id, run_id, event_type),
    FOREIGN KEY (account_id, run_id) REFERENCES solo_run(account_id, run_id) ON DELETE CASCADE
);
