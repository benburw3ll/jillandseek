# 0012. What someone saw when they compared a pair is kept

- Status: Accepted (2026-12-16)
- Date: 2026-12-16
- Deciders: the owner
- Supersedes / Narrows: narrows [0008](0008-lost-post-pairs.md) points 2 and 4 by one record

Accepted 2026-12-16. The owner asked that day for the app to get stronger with each look, and left the details to the session. The details below are the session's calls, and a new record changes any of them.

## Context

- A look compares photos by eye ([0010](0010-looks.md) point 6), and almost every comparison ends in "not the same dog". In the look of 2026-12-16, two passes ruled out several dozen close pairs, each for a reason no field holds: an eye's colour, a white toe, the shape of an ear.
- Every run replaces a lost post's pairs ([0008](0008-lost-post-pairs.md) point 4). So a pair ruled out by eye comes back first in the list, and the next look does the same work again.
- A pair that looked good is as easily lost: nothing in the app says which pairs were worth a message.
- The bands can't learn this. They rank words, and the words of two black-and-tan dogs agree.

## Decision

1. **The word is Verdict:** what someone saw when they compared a pair's two dogs. One of `not-it`, `maybe` and `likely`. None of them says the dogs are the same dog ([0001](0001-purpose.md) point 3).
2. **One record, `pair_verdict`, by its own migration:** `lost_listing_id` and `listing_id` (together the key), `verdict`, `note` (what decided it, in a few words, at most 300 characters), and `decided_at`. A new verdict on the same pair replaces the old one, and a verdict can be taken back.
3. **It outlives a run.** A run never deletes a verdict. It belongs to the two listings, whether or not the pair is kept by that run.
4. **What it changes is what is shown, never the score.** The score, the band and the reasons stay the matcher's.
   - A `not-it` pair leaves the lists and the counts of likely pairs. A count says how many are ruled out, and they can be shown again.
   - A `likely` pair comes first, then `maybe`, then the pairs nobody has compared.
5. **It covers the dog, not the post.** When two listings are known to be one dog ([0009](0009-saved-posts.md), #101), a verdict on one is the verdict on both.
6. **Who gives one:** the owner on the screens, or a look through the app's own API, with a script that reads a file. The app never gives one, and the photo model never does ([0011](0011-photo-prints.md)).
7. **Deletion follows the listings.** Deleting either listing deletes its verdicts. Logs hold counts only, and a note stays in the data home ([0003](0003-privacy.md)).

## Consequences

- The next look starts with the pairs nobody has compared, and the owner opens the page to the few worth a message.
- A wrong `not-it` hides a real match. So the ruled-out pairs stay one press away with their notes, and a listing whose photo changes shows its ruled-out pairs again as not compared.
- Verdicts are a record of pairs judged by eye, which the matcher's lines can later be checked against, on this computer only.
- AGENTS.md gets the word Verdict in Terms.

## Alternatives considered

**B. Delete a ruled-out pair.** It is simple, and the next run makes it again.

**C. Let a verdict change the score.** The ranking would look better at once. But a band would then mean two things, and nobody could tell a matcher's "strong" from a person's.

**D. Keep the verdicts in a look's notes.** That is how it works today. The notes are read by the session that wrote them and by nothing else.
