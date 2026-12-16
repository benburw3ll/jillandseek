-- One dog held twice is one dog (#101). A migration runs in one transaction: no BEGIN or COMMIT.
--
-- `same_as_key`: a saved post's sameAs as written, kept until the older record it names is held,
-- so it is linked whatever order the posts are saved or read in.
ALTER TABLE listings ADD COLUMN same_as_key TEXT;

-- `saved_words`: what a saved post added to a listing a list read holds under the same link, apart
-- from the source's own words, which every read replaces. `saved_seen_at`: when that post was last
-- saved, so the prune clears its words on a saved post's line, and deleting the post clears them.
ALTER TABLE listings ADD COLUMN saved_words TEXT;
ALTER TABLE listings ADD COLUMN saved_seen_at TEXT;

-- `post_key`: the key that tells a post apart from the others at its link, when a look gave one.
-- The link is a post's identity, and the key counts only when one link holds several posts. A
-- saved post's source key keeps its key after a '#', as before.
ALTER TABLE listings ADD COLUMN post_key TEXT;
UPDATE listings SET post_key = substr(source_key, instr(source_key, '#') + 1)
WHERE source_id = 'saved-posts' AND instr(source_key, '#') > 0;
