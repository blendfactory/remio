ALTER TABLE photos ADD COLUMN timeline_at TEXT GENERATED ALWAYS AS (
    COALESCE(
        replace(substr(json_extract(exif_json, '$.captured_at'), 1, 10), ':', '-')
        || substr(json_extract(exif_json, '$.captured_at'), 11),
        saved_at
    )
) VIRTUAL;

CREATE INDEX photos_family_timeline
    ON photos (family_id, timeline_at DESC, id DESC) WHERE status = 'ready';
