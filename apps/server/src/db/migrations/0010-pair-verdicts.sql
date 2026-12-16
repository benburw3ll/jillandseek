-- What someone saw when they compared a pair (ADR-0012): one verdict per lost post and other
-- listing, replaced by a newer one and taken back by deleting it. A pairing run never touches this
-- table, so a verdict outlives the pairs it was given on. A migration runs in one transaction: no
-- BEGIN or COMMIT here.
--
-- The two `*_photos_seen` columns hold the listings' photo links as they were when the verdict
-- was given: a listing whose photos change shows its pairs again as not compared.
-- Deleting either listing deletes the verdict, so the listings' deletion line covers verdicts.
CREATE TABLE pair_verdicts (
  lost_listing_id INTEGER NOT NULL REFERENCES listings (id) ON DELETE CASCADE,
  listing_id INTEGER NOT NULL REFERENCES listings (id) ON DELETE CASCADE,
  verdict TEXT NOT NULL CHECK (verdict IN ('not-it', 'maybe', 'likely')),
  note TEXT NOT NULL DEFAULT '' CHECK (length(note) <= 300),
  decided_at TEXT NOT NULL,
  lost_photos_seen TEXT NOT NULL,
  listing_photos_seen TEXT NOT NULL,
  PRIMARY KEY (lost_listing_id, listing_id)
) STRICT;

CREATE INDEX pair_verdicts_listing_id ON pair_verdicts (listing_id);
