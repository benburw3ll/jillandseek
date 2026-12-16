# 0009. A post the owner pastes, or a look brings back, becomes a listing

- Status: Accepted (2026-12-16)
- Date: 2026-12-16
- Deciders: the owner
- Supersedes / Narrows: narrows [0008](0008-lost-post-pairs.md) point 9 and [0002](0002-sources.md) point 5 by one more way in

Accepted 2026-12-16. Asked that day whether posts read on public lost and found pages may be saved into the app, the owner answered yes: the words, the photo's link and the post's link, on this computer only (issue #87, the recommended option). The details below are the build session's calls, and a new record changes any of them.

## Context

- The app holds Minneapolis's three lists and nothing else. On 2026-12-14 a look by hand through public posts found four possible pairs, and the app could rank none of them, because it held none of those dogs.
- [0008](0008-lost-post-pairs.md) point 9 lets a lost post in only from a cleared automatic source or from capture, which [0002](0002-sources.md) point 5 describes as the O6 extension. A post typed or pasted in is neither.
- The records already fit: a listing has the post's `text`, its `url`, its `photo_urls`, a kind and traits ([0005](0005-records.md)), and it is unique by its source and the source's key.
- A listing is deleted 90 days after it leaves its source ([0003](0003-privacy.md) point 3). A saved post has no list to leave, so without a line of its own it would stay forever.

## Decision

1. **A saved post is a listing**, of kind `lost`, `found`, `shelter-stray` or `sighting`, or `unknown` when nothing says. It belongs to one registry source for saved posts with access `capture`: no collector, never swept, never marked gone by a read. There are two ways in: the owner pastes it, or a session saves it during a look the owner asked for ([0010](0010-looks.md)).
2. **The link is required, and it is the post's identity.** Saving a link that is already held updates that listing and never makes a second one. Two posts seen on one page without links of their own are told apart by a short key the saver gives.
3. **What is kept:** the post's words, its link, its photo's address, its place, its date and its traits. No contact line is kept in a field of its own, and a look leaves names, phone numbers and addresses out of the words it saves. The picture is never kept ([0003](0003-privacy.md) point 4).
4. **Its traits are read by rule**, from the words, with the tables the matcher already has. No model is called by the app. Whoever saves the post may correct every field first, and a field nothing names stays unknown.
5. **It is searched at once.** A saved lost post is paired like any other ([0008](0008-lost-post-pairs.md)). A saved found post, stray or sighting is scored against the missing dogs and the lost posts.
6. **A saved post ends.** It can be marked reunited or deleted by hand, and either one takes its pairs and matches with it. One that nobody has saved again or looked at for 90 days (`JILL_KEEP_GONE_DAYS`) is deleted by the prune.
7. **Logs hold ids and counts only**, and nothing from a saved post leaves the computer.

## Consequences

- The app can weigh a dog from any site a person can read, with no new reading of its own.
- The Lost posts page fills from looks, so ADR-0008's pairs are exercised by real posts before any new source clears.
- A saved post is as fresh as the last look. A dog that went home stays until someone says so, and the screens show when a post was last looked at.
- A look saves many posts at once, so the server takes them from a file the session wrote, through the same checks as one pasted post.

## Alternatives considered

**B. Keep the dog form as the only way in** (0008's option D). No new code. But a lost post becomes one of the owner's own dogs, and a found post has no way in at all.

**C. Wait for the capture extension (O6).** One way in for every page, but it is v1.1, and the posts are needed now. When it comes, it can save through the same route.

**D. Read the words with a model.** Better with messy posts. It would send a stranger's words to an outside service, which needs its own record.
