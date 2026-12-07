CREATE TABLE users (
    id TEXT PRIMARY KEY NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('active', 'inactive'))
);

CREATE TABLE access_identities (
    issuer TEXT NOT NULL,
    subject TEXT NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id),
    PRIMARY KEY (issuer, subject),
    UNIQUE (issuer, user_id)
);

CREATE TABLE families (
    id TEXT PRIMARY KEY NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('active', 'inactive'))
);

CREATE TABLE family_memberships (
    family_id TEXT NOT NULL REFERENCES families(id),
    user_id TEXT NOT NULL REFERENCES users(id),
    role TEXT NOT NULL CHECK (role IN ('boss', 'member')),
    status TEXT NOT NULL CHECK (status IN ('active', 'inactive')),
    PRIMARY KEY (family_id, user_id)
);

CREATE TABLE photos (
    id TEXT PRIMARY KEY NOT NULL,
    family_id TEXT NOT NULL REFERENCES families(id),
    uploader_id TEXT NOT NULL REFERENCES users(id),
    title TEXT NOT NULL,
    mime TEXT NOT NULL,
    bytes INTEGER NOT NULL CHECK (bytes > 0),
    sha256 TEXT NOT NULL,
    storage_mode TEXT NOT NULL CHECK (storage_mode IN ('original', 'avif-only')),
    status TEXT NOT NULL CHECK (status IN ('pending', 'ready')),
    saved_at TEXT
);

CREATE INDEX photos_family_ready
    ON photos (family_id, saved_at DESC, id DESC) WHERE status = 'ready';
