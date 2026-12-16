# Roadmap

Jill and Seek is a lost-dog finder that starts in Minnesota. It searches every source it is allowed to read, keeps a record of every source it learns about, and gets better at matching as it grows. It starts on the owner's own computer, where the owner uses it to find dogs for other people, and becomes a public website later.

It aims to beat the finders people use today on four measures the app can report ([ADR-0001](adr/0001-purpose.md)): **coverage** (the Minnesota sources in its registry, and the share read automatically), **freshness** (a listing is in Jill and Seek within 30 minutes of appearing at an automatic source), **matching** (recall at 20 on a synthetic test set) and **one search instead of ten sites**. A match is a ranking, never an identification. It is free to use.

## Roadmap

The outcomes sit in lanes, and the order of the tables below is the build order. Each outcome is a GitHub milestone, and its issues are the work list. The Project's Milestones board shows the same lanes, with one card per milestone. The owner drags a card to change the order, and these tables follow the board.

### Everyday

What is being built now: v1, the version the owner uses first, and whatever using it turns up.

| Outcome | What it gives the owner | Status |
| --- | --- | --- |
| O7 Find a dog from a photo | Drop a photo on the home screen: the Claude API fills in the dog's traits, and the search runs on one screen | Started |
| O3 The first sources | A registry of every known source, a sweep on a schedule, and the first Minnesota collectors filling the database | Started |
| O8 Every lost post is searched | Each lost-dog post Jill and Seek holds is searched against every other listing by itself, the likely pairs are on one page, and a contact sheet puts their photos side by side | Started |

### Advanced

v1.1. Each one builds on O4's matching and waits its turn after v1.

| Outcome | What it gives the owner | Status |
| --- | --- | --- |
| O5 Watches that keep looking (v1.1) | A dog's search re-runs on every sweep and alerts the owner on a new match | Planned |
| O6 The capture extension (v1.1) | A Chrome extension sends the posts on the page the person opened into Jill and Seek | Planned |

### Later and parked

None yet. Ideas not yet designed (AI second looks, a source-finding agent, the public website, a nonprofit) are draft items on the Project with Version Later, and become outcomes only when the owner picks them.

### Done

| Outcome | What it gives the owner | Status |
| --- | --- | --- |
| O1 Decide the shape | Every decision the build rests on is an accepted ADR: purpose, sources, privacy, stack, records, AI | Done |
| O2 The bare bones | The workspace, its gate, the database, the server and the site's first pages run on the owner's computer | Done |
| O4 Search for a missing dog | Enter a missing dog and see every collected listing ranked against it, with reasons | Done |

O1 came first: its six ADRs were accepted on 2026-11-26, and nothing is built ahead of the ADR that binds it (AGENTS.md, hard rule 1). O2 to O4 are v1 and were built in order, because each one reads what the one before it stores. O3 stays open while more sources are checked and read. The owner put O7 first on 2026-11-27: it starts with the Claude API's decision record, its capped client and its key, and nothing calls a model before they are in. The owner asked for O8 on 2026-12-07. Its pairing and its page are built first ([ADR-0008](adr/0008-lost-post-pairs.md)), and it stayed empty for lack of posts until 2026-12-16, when the owner chose two ways in: posts the owner pastes ([ADR-0009](adr/0009-saved-posts.md)), and a look, where a session reads public lists in a browser when the owner asks ([ADR-0010](adr/0010-looks.md)). The same day added sorting by how alike two photos are, on this computer ([ADR-0011](adr/0011-photo-prints.md)), keeping what someone saw when they compared a pair ([ADR-0012](adr/0012-pair-verdicts.md)), and placing a post by its postal code ([ADR-0013](adr/0013-postal-codes.md)). A source of lost posts the app may read by itself is still wanted, and needs written permission from the places that hold them. O5 and O6 are v1.1: both build on O4's matching.
