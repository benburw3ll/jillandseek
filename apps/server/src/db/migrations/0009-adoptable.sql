-- A shelter's adoptable list (#102). A migration runs in one transaction: no BEGIN or COMMIT.
--
-- A dog the stray list holds and the adoptable list shows too is one listing, the stray list's, by
-- the shelter's animal number. These say what the adoptable list says of it, apart from the
-- stray list's own columns, which every read of that list replaces:
-- `adoptable_since`: when the app first saw it on the adoptable list.
-- `adoptable_seen_at`: the last read of that list that showed it, and null once a full read of
-- it doesn't. While it is set, a full read of the stray list never marks the listing gone.
-- `adoptable_pending`: 1 when the card said a pre-adoption is pending, an adopter waiting.
-- `adoptable_photo`: the adoptable card's photo, shown when the listing has none of its own.
ALTER TABLE listings ADD COLUMN adoptable_since TEXT;
ALTER TABLE listings ADD COLUMN adoptable_seen_at TEXT;
ALTER TABLE listings ADD COLUMN adoptable_pending INTEGER;
ALTER TABLE listings ADD COLUMN adoptable_photo TEXT;
