-- Two marks a saved post can carry (ADR-0009). A migration runs in one transaction: no BEGIN or
-- COMMIT. Only saved posts are ever marked, so every listing stored before this keeps both null.
--
-- `reunited_at`: when it was marked reunited (point 6). It is then off every search, the pairing
-- and the matching, and its pairs and matches are deleted.
ALTER TABLE listings ADD COLUMN reunited_at TEXT;

-- `same_as_id`: an older saved post of the same dog, posted twice. Both are kept, a pair between
-- two posts of one dog is never made, and the dog's pairs show once. Deleting the older post
-- clears the mark.
ALTER TABLE listings ADD COLUMN same_as_id INTEGER REFERENCES listings (id) ON DELETE SET NULL;
