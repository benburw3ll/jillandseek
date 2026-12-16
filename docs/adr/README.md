# Decision records

Why Jill and Seek is built the way it is. One file per decision, numbered. An accepted record is never edited; to change one, write a new one that supersedes it. Copy `0000-template.md`.

| ADR | Decision | Status |
| --- | -------- | ------ |
| [0001](0001-purpose.md) | Jill and Seek is a Minnesota-deep aggregator, measured four ways: coverage, freshness, matching and one search | Accepted (2026-11-26) |
| [0002](0002-sources.md) | Read only what a site allows, and capture the rest through the person's own browser | Accepted (2026-11-26) |
| [0003](0003-privacy.md) | Keep only what the public post showed, on the owner's computer, for a limited time | Accepted (2026-11-26) |
| [0004](0004-stack.md) | A TypeScript pnpm workspace: React and Vite for the site, Hono on Node for the server, SQLite | Accepted (2026-11-26) |
| [0005](0005-records.md) | One Listing record for every kind of post, and one set of words | Accepted (2026-11-26) |
| [0006](0006-ai.md) | Rules first, with AI behind one capped client later | Accepted (2026-11-26) |
| [0007](0007-claude-api-photo-fill.md) | The Claude API reads a missing dog's photo into the form, behind the capped client | Accepted (2026-11-28) |
| [0008](0008-lost-post-pairs.md) | Every lost post is searched against the other listings, as pairs | Accepted (2026-12-07) |
| [0009](0009-saved-posts.md) | A post the owner pastes, or a look brings back, becomes a listing | Accepted (2026-12-16) |
| [0010](0010-looks.md) | Claude looks through public lost and found lists when the owner asks | Accepted (2026-12-16) |
| [0011](0011-photo-prints.md) | A small model on this computer sorts listings by how alike the photos are | Accepted (2026-12-16) |
| [0012](0012-pair-verdicts.md) | What someone saw when they compared a pair is kept | Accepted (2026-12-16) |
| [0013](0013-postal-codes.md) | A postal code places a post more closely than its town | Accepted (2026-12-16) |

A new decision starts as an issue filed with the ADR issue template, in the milestone of the outcome it binds.
