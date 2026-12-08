# 0008. Every lost post is searched against the other listings, as pairs

- Status: Accepted (2026-12-07)
- Date: 2026-12-07
- Deciders: the owner
- Supersedes / Narrows: narrows [0005](0005-records.md) points 1 and 2 by one word and two records

Accepted 2026-12-07. The owner asked on that day for Jill and Seek to look at lost-dog sites by itself and search everything for each post, and option A below was taken with that request. The details in the Decision are the build session's calls, and a new record changes any of them.

## Context

- Today a search starts only when the owner types a dog in (O4, O7). `lost` is one of a listing's kinds ([0005](0005-records.md)), and the matcher sets a lost post aside when it scores one against a dog (`lost-post`). Nothing scores a lost post against a found one.
- The owner wants the matcher exercised by real posts without typing each one in, in the hope of a real hit one day.
- No source of lost posts is read today: the one automatic source carries shelter strays. Checked on 2026-12-07 through the app's own fetcher, with its own User-Agent:
  - **nØkill Network.** Its robots file disallows `/api/` for the generic agent, and its developers page answered 403.
  - **Pet FBI.** Its robots file allows everything. Its terms of use (last updated 2025-10-24) license personal use, forbid getting information by any means the site does not itself provide, and forbid any other use of its content without its written permission. Its search page loads its reports by script.
  - **Craigslist.** Its terms of use forbid collecting its content by robots, scripts, scrapers or any automated means.
- Facebook and Nextdoor wait on the capture decision ([0002](0002-sources.md) point 5). PawBoost, Petco Love Lost and Reddit said no on 2026-11-26.
- A match is keyed by a dog and a listing ([0005](0005-records.md)). A dog is the owner's own entry: it has photos in the data home, and it is deleted 30 days after it is marked found ([0003](0003-privacy.md)). A listing is a stranger's post, deleted 90 days after it leaves its source.
- Every lost post against every other listing is the product of the two counts. A match row holds its reasons as text.

## Decision

1. **A lost post is a search.** Every stored listing of kind `lost` that is still at its source, and is not known to be another animal, is scored against every listing of another kind. Nobody types it in.
2. **The word is Pair:** one lost post scored against one other listing, as a ranking and never an identification ([0001](0001-purpose.md) point 3). Two records, by their own migration:
   - **pair**
     - `lost_listing_id`, `listing_id` (together the key). The second is never a lost post.
     - `score`: a number from 0 to 1, used for ordering and never shown.
     - `band`: `strong` | `possible`.
     - `reasons`: a list of plain-word sentences.
     - `computed_at`.
   - **pair_run**: one row, the last run. `ran_at`, and the counts `lost_posts`, `compared` and `kept`.
3. **The same matcher.** A pair is scored by `scoreListing`, given a search built from the lost post: its last-seen time is the post's `posted_at`, or `first_seen_at` when it has none, and its place and traits are the post's own. Nothing new is weighed and no model is called ([0006](0006-ai.md)). Two things differ from a dog's search:
   - A lost post is written after the dog went missing, so a listing dated up to 7 days before the lost post is not set aside as dated before it.
   - A reason names the lost post, never "last seen": the post's date is when it was written, not when anyone saw the dog.
4. **Only likely pairs are kept.** A pair is stored when its band is `strong` or `possible` and nothing sets it aside. A weak or set-aside pair is not stored. Each run replaces a lost post's pairs, and a lost post that has left its source, or is no longer a lost post, loses its pairs.
5. **When it runs.** After every sweep that read a source, once the missing dogs are matched, and when the owner asks for it from the page. Each lost post is paired in its own transaction, so one that fails keeps its last pairs and never stops the others.
6. **The screen** is one page, Lost posts: the pairs best first, with both listings side by side, the band, the reasons and a link to each original post. It says how many lost posts were searched, against how many listings, and when. With no lost post held it says so, and that no source of lost posts is read yet.
   - The wording follows [0001](0001-purpose.md) point 3: a "possible pair", and go and see the dog. Never "found" or "the same dog".
7. **Nobody is contacted and nothing leaves the computer** ([0003](0003-privacy.md) point 6). The app never writes to a poster, a finder or a shelter. What to do with a pair is the owner's. There is no alert: alerts are O5's.
8. **Deletion follows the listings.** Deleting either listing deletes the pair, so [0003](0003-privacy.md)'s lines cover pairs with no new line. Logs hold counts and timings only.
9. **This record clears no source.** Lost posts arrive only as [0002](0002-sources.md) allows: from an automatic source whose check cleared, or from capture (O6).
10. **Unknown stays unknown** ([0005](0005-records.md) point 4). A listing of kind `unknown` is never searched as a lost post. It is one of the listings a lost post is searched against.

## Consequences

- The Lost posts page stays empty until a source of lost posts is read. Three ways lead there: Pet FBI's written permission (a `Do:` draft for the owner), capture (O6), and the checks still open in O3.
- Once lost posts arrive, the matcher is exercised by real posts on every sweep, and a likely pair shows up without the owner entering anything.
- The work of a run grows with lost posts times other listings. That is fine for a few thousand listings. Past that, a run needs to compare only what is near, which is a later change.
- A dog the owner enters and a lost post about the same dog are searched separately, and show on different pages.
- [0005](0005-records.md)'s Match, and its set-aside reason `lost-post`, stand as they are.
- AGENTS.md gets the word Pair in Terms and a Pairing entry under Platform.

## Alternatives considered

**B. Make a dog from every lost post.** Every screen and the matcher would work unchanged. But it mixes strangers' posts into the owner's own list of dogs, gives them a dog's deletion line instead of a listing's, and stores one match row for every listing against every lost post.

**C. Keep every pair, as matches are kept.** Nothing would be left out, and a weak pair could still be read. But the rows are the product of two counts that both grow with every source, and almost all of them would be weak.

**D. Leave it as it is.** The owner copies a lost post into the form by hand. That tests the matcher only as often as the owner types, and never on a post the owner did not see.
