CREATE INDEX photos_family ON photos (family_id);

CREATE TABLE r2_daily_operations (
    day TEXT NOT NULL,
    operation TEXT NOT NULL CHECK (operation IN ('read', 'write')),
    used INTEGER NOT NULL CHECK (used > 0),
    PRIMARY KEY (day, operation)
);
