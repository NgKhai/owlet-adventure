CREATE TABLE level (
    level_id text NOT NULL,
    version integer NOT NULL CHECK (version > 0),
    sort_order integer NOT NULL CHECK (sort_order > 0),
    PRIMARY KEY (level_id, version)
);

INSERT INTO level (level_id, version, sort_order) VALUES
    ('level-01', 1, 1),
    ('level-02', 1, 2),
    ('level-03', 1, 3),
    ('level-04', 1, 4),
    ('level-05', 1, 5);
