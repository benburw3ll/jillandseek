-- The records of ADR-0008 point 2: a pair is one lost post scored against one other listing, as a
-- ranking and never an identification. Only a likely pair is stored (band strong or possible,
-- nothing set aside), so there is no set-aside column. Reasons are JSON text, and times are ISO
-- 8601 UTC text. A migration runs in one transaction: no BEGIN or COMMIT here.

-- Deleting either listing deletes the pair, so the listings' deletion line covers pairs.
CREATE TABLE pairs (
  lost_listing_id INTEGER NOT NULL REFERENCES listings (id) ON DELETE CASCADE,
  listing_id INTEGER NOT NULL REFERENCES listings (id) ON DELETE CASCADE,
  score REAL NOT NULL,
  band TEXT NOT NULL,
  reasons TEXT NOT NULL DEFAULT '[]',
  computed_at TEXT NOT NULL,
  PRIMARY KEY (lost_listing_id, listing_id)
) STRICT;

-- The Lost posts page's order, best first.
CREATE INDEX pairs_score ON pairs (score);
CREATE INDEX pairs_listing_id ON pairs (listing_id);

-- The last pairing run: one row, id 1, and counts only.
CREATE TABLE pair_runs (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  ran_at TEXT NOT NULL,
  lost_posts INTEGER NOT NULL,
  compared INTEGER NOT NULL,
  kept INTEGER NOT NULL
) STRICT;
