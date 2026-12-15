-- The owner gave the day a dog was last seen and no time (#94): 1 when only the day is known, and
-- `last_seen_at` is then the start of that day on the owner's clock. Dogs saved before this were
-- all given a time, so they take 0 and keep it. A migration runs in one transaction: no BEGIN or
-- COMMIT.
ALTER TABLE dogs ADD COLUMN last_seen_day_only INTEGER NOT NULL DEFAULT 0 CHECK (last_seen_day_only IN (0, 1));
