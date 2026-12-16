-- Photo prints (ADR-0011): 384 numbers an open model reads from one photo, kept only to sort a
-- list by the closest photo. A migration runs in one transaction: no BEGIN or COMMIT.
--
-- One row per photo read: one of a missing dog's own photos (`dog_id` and its file name `photo`),
-- or one listing's first photo, read by the sweep or given by the person adding a saved post
-- (`listing_id`). Each row is deleted with its dog or listing, and a dog photo's with that photo.
--
-- `origin`: 'dog', 'sweep' (read from a cleared source) or 'given' (handed in on Add a post, and
-- dropped once read). `image_hash`: the sha256 of the picture's bytes, so a picture the sweep
-- meets on more than one listing (a "no picture yet" stand-in) is known and given no print, the
-- ones made before included. `print`: 384 little-endian float32 numbers, or null when none was
-- made. `outcome` says why: 'made', 'repeat', 'not-jpeg' or 'failed' (a picture that will never
-- read). A read that failed in a way a later try can get past leaves no row, so it is tried again.
-- `model` names the model that made the print: prints from two models are never compared.
CREATE TABLE photo_prints (
  id INTEGER PRIMARY KEY,
  dog_id INTEGER REFERENCES dogs (id) ON DELETE CASCADE,
  photo TEXT,
  listing_id INTEGER REFERENCES listings (id) ON DELETE CASCADE,
  origin TEXT NOT NULL CHECK (origin IN ('dog', 'sweep', 'given')),
  image_hash TEXT,
  print BLOB,
  outcome TEXT NOT NULL CHECK (outcome IN ('made', 'repeat', 'not-jpeg', 'failed')),
  model TEXT,
  made_at TEXT NOT NULL,
  CHECK ((dog_id IS NULL) <> (listing_id IS NULL)),
  CHECK ((dog_id IS NULL) = (photo IS NULL)),
  CHECK ((origin = 'dog') = (dog_id IS NOT NULL)),
  CHECK ((outcome = 'made') = (print IS NOT NULL)),
  CHECK (print IS NULL OR (length(print) = 1536 AND model IS NOT NULL))
);

CREATE UNIQUE INDEX photo_prints_dog_photo ON photo_prints (dog_id, photo) WHERE dog_id IS NOT NULL;
CREATE UNIQUE INDEX photo_prints_listing ON photo_prints (listing_id) WHERE listing_id IS NOT NULL;
CREATE INDEX photo_prints_hash ON photo_prints (image_hash) WHERE image_hash IS NOT NULL;
