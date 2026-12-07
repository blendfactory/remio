INSERT INTO users VALUES
    ('test-owner', 'active'), ('test-member', 'active'),
    ('test-outsider', 'active'), ('test-inactive', 'inactive');
INSERT INTO families VALUES ('test-family', 'active'), ('other-family', 'active');
INSERT INTO family_memberships VALUES
    ('test-family', 'test-owner', 'boss', 'active'),
    ('test-family', 'test-member', 'member', 'active'),
    ('test-family', 'test-inactive', 'member', 'active'),
    ('other-family', 'test-outsider', 'boss', 'active');
INSERT INTO access_identities VALUES
    ('https://remio.example.invalid', 'owner-sub', 'test-owner'),
    ('https://remio.example.invalid', 'member-sub', 'test-member'),
    ('https://remio.example.invalid', 'outsider-sub', 'test-outsider'),
    ('https://remio.example.invalid', 'inactive-sub', 'test-inactive');
INSERT INTO photos (id, family_id, uploader_id, title, mime, bytes, sha256, storage_mode, status, saved_at)
VALUES ('00000000-0000-4000-8000-000000000099', 'other-family', 'test-outsider',
        '別の家族の写真', 'image/jpeg', 1, 'fixture', 'original', 'ready', CURRENT_TIMESTAMP);
