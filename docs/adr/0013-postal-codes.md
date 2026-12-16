# 0013. A postal code places a post more closely than its town

- Status: Accepted (2026-12-16)
- Date: 2026-12-16
- Deciders: the owner
- Supersedes / Narrows: adds one value to `place_precision` in [0005](0005-records.md) point 2

Accepted 2026-12-16. The owner asked that day for the app to get stronger with each look, and left the details to the session. The details below are the session's calls, and a new record changes any of them.

## Context

- A place is known as a `point`, a `town` or a `county` ([0005](0005-records.md)). No source gives points, so every listing is placed at its town's middle.
- A town says little in a big city. Two posts a kilometre apart and two posts at opposite ends of the city both read "the same town".
- In the look of 2026-12-16 about nine in ten held listings gave a postal code, and nothing read it. The best lead of that look had the same code on both posts and ranked 19th of 27 for its own lost dog.
- The US Census Bureau publishes a middle point and a land area for every code, in the same public-domain Gazetteer the towns table comes from.

## Decision

1. **One more precision, `zip`:** a place put at the middle of its postal code. It stands between `point` and `town`.
2. **The table is local.** `packages/core/src/zips-data.ts` holds Minnesota's codes and its neighbours' within 60 km, made by a script from a file downloaded by hand. The app asks no outside service where anything is ([0003](0003-privacy.md)).
3. **Only a small code is used over a town.** A code whose land would fill a circle of at most 5 km radius is closer than a town's middle in a city, and a larger one is not. A larger code places a post only when its town can't, at precision `town`, since it says about as much.
4. **A code that disagrees with its town is ignored.** More than 30 km from the town the post names, it is a slip or somebody's mailing address.
5. **It is read from the place only,** never from a post's other words, where a pound's, a vet's or an owner's own address may stand. Two different codes in one place name neither.
6. **Close counts for more when both places are fine.** Between two points or codes, two fifths of the nearness is gone a few kilometres out. Animal groups cite a 2021 study of Dallas strays in which 70% of the reunited dogs that weren't found at home had gone less than a mile ([Best Friends](https://bestfriends.org/node/711313)). A dog never reunited may have gone further, so a far pair loses points and is never ruled out.
7. **A missing dog's own place works the same way:** a code in the street or landmark the owner gave.
8. **Stored listings are placed again** once, when the data home opens, and are matched again by the next sweep.

## Consequences

- Nearness tells one end of a city from the other, which is where most posts are.
- Two posts with the same code say so in their reason: "The same postal code".
- A code is an area and its middle is a guess, so the matcher still allows a few kilometres either way and gives it a little less than a point.
- The table adds about 45 kB to what the site loads, because the matcher's package is shared with it.
- Bands move for some pairs. The synthetic set gives towns only, so `pnpm eval:match` can't show the gain. It is checked on the pairs a look judged by eye, on this computer.

## Alternatives considered

**B. Place the cross streets.** It is closer still. It needs a street table of the whole state or an outside geocoder, and many posts spell a street in ways no table holds. It can come later as `point`.

**C. Compare the codes as words.** The same code would add points and a neighbouring one none, though they can be a street apart.

**D. Leave it.** The towns are right for small towns, and wrong for the metro, where most lost dogs are posted.
