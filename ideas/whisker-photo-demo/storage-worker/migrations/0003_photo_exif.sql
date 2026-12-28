ALTER TABLE photos ADD COLUMN exif_json TEXT
    CHECK (exif_json IS NULL OR (length(exif_json) <= 512 AND json_valid(exif_json)));
