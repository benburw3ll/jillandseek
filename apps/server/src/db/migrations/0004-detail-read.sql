-- When a listing's own page was read for what its list card leaves out, such as a stray's colour
-- (#33). A collector reads that page once per listing, ever: a listing with this set is never
-- asked for again, whether or not anything came out of the page. Listings stored before this have
-- it null, so each gets its one read too. A migration runs in one transaction: no BEGIN or COMMIT.
ALTER TABLE listings ADD COLUMN detail_read_at TEXT;
