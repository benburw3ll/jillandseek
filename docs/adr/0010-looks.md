# 0010. Claude looks through public lost and found lists when the owner asks

- Status: Accepted (2026-12-16)
- Date: 2026-12-16
- Deciders: the owner
- Supersedes / Narrows: narrows [0002](0002-sources.md) point 1 for a look, and only for a look

Accepted 2026-12-16. Asked that day, the owner answered: yes to looking through public pages and saving what is found; not yet to Facebook and Nextdoor; the metro first, then the state; and for a strong match, a message ready to send and nothing sent (issue #91, the recommended option).

## Context

- The owner asked for a look on 2026-12-14 and again on 2026-12-16, and expects this to be how the app is used most: a session looks, and the app keeps and ranks what it saw.
- [0002](0002-sources.md) point 1 counts a site that refuses the app's plain request as a no. PawBoost did that on 2026-11-26, so as written the record closes it to a look too.
- Seen on 2026-12-15 and 2026-12-16 in the desktop app's browser pane, signed in to nothing: PawBoost's lost and found list pages opened with no check, and its single-dog pages showed a bot check. Its robots file allowed everything when it was read on 2026-11-26. Its terms of service (updated June 29, 2020), read in full, say nothing about automated reading.
- All four possible pairs of the first look had both posts on PawBoost, where anyone can see them side by side. A pair split across two sites is the one nobody has put together yet.
- A look means the session's model sees public posts and their photos. Hard rules 2 and 7 were written for the app, which still sends a listing to no model.

## Decision

1. **A look** is a session reading public lost and found lists in an ordinary browser because the owner asked in that session. It is never scheduled, and never started by the app, the sweep or a script.
2. **What may be opened:** public list pages that need no login and show no check, on a site whose robots file and terms were read in full and forbid neither automated reading nor this use. The registry entry records the date and what they said.
3. **A refusal still ends it.** A bot check, a captcha, a login or a refused page ends the look at that site. It is not retried, passed or reached another way. Facebook, Nextdoor and Reddit stay out, and so does every site whose terms forbid automated reading, such as Craigslist.
4. **A person's pace and reach:** one page of a site at a time, at least ten seconds apart, at most the newest eight pages of one list. No script loops over pages. No page or picture is saved.
5. **What is kept** goes into the app as saved posts ([0009](0009-saved-posts.md)), or into a private note under `data/runs/`. Nothing from a post reaches the repo, an issue or a PR.
6. **Photos decide.** A pair is reported as likely only after both photos were looked at. The report says what agrees, what differs and what one fact would settle it, and never says the dogs are the same dog ([0001](0001-purpose.md) point 3).
7. **Nobody is contacted.** For a strong pair the report carries a short message the owner can send. Sending it is the owner's.
8. **The app reads nothing new because of this.** The sweep and its fetcher keep [0002](0002-sources.md) whole, and a site that refused the app's own request stays closed to the app, its photos included.

## Consequences

- Coverage grows on the day of a look, without a collector for each site, and the pairs that cross two sites become visible.
- A look costs the session's time and the owner's usage, and it is only as fresh as the last one. Automatic sources stay the better answer wherever a site allows them.
- The routine is a skill kept with the owner's other skills, outside this repo. It carries these limits word for word.

## Alternatives considered

**B. PawBoost's official feed, shown in the app.** It is offered to any website, but it is a frame drawn by PawBoost's own script: the app could show it and never match anything in it.

**C. The owner opens the pages, and the O6 extension captures them.** No new rule is needed. It is v1.1, and the owner does the looking.

**D. Leave [0002](0002-sources.md) as it is.** Lost posts arrive by paste or by written permission, and the four pairs of the first look would not have been seen.
