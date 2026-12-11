import type { Dog } from '../src/dog.ts'
import type { Listing } from '../src/listing.ts'
import { rankScored, scoreListing } from '../src/match/score.ts'
import type { Band } from '../src/match.ts'
import type { EvalSet } from './generate.ts'

// How well a matcher ranks the true listings of the synthetic set (#18), and how much its bands
// claim (#77). Recall at 20 is one of the purpose ADR's four measures (ADR-0001 point 2).

/** One listing as a matcher ranks it: its id, and its band when the matcher gives bands. */
export type Ranked = { listingId: number; band?: Band }

/** A matcher ranks every listing for one dog, best first. */
export type Matcher = (dog: Dog, listings: readonly Listing[]) => Ranked[]

/** The trivial baseline: newest first, by when the post was made (or first read), ties by id. It gives no bands. */
export const newestFirst: Matcher = (_dog, listings) =>
  [...listings]
    .sort((a, b) => {
      const at = (l: Listing) => l.postedAt ?? l.firstSeenAt
      return at(b) < at(a) ? -1 : at(b) > at(a) ? 1 : a.id - b.id
    })
    .map((l) => ({ listingId: l.id }))

/** The matcher of #19 at a fixed "now": every listing scored, best first, set-aside ones last. */
export const scoredAt =
  (now: string): Matcher =>
  (dog, listings) =>
    rankScored(listings.map((l) => ({ listingId: l.id, ...scoreListing(dog, l, now) }))).map((s) => ({
      listingId: s.listingId,
      band: s.band,
    }))

export type Figures = {
  seed: number
  dogs: number
  listings: number
  trueListings: number
  /** The share of true listings ranked in the top 5 for their dog, from 0 to 1. */
  recallAt5: number
  /** The share of true listings ranked in the top 20 for their dog, from 0 to 1. */
  recallAt20: number
  /** The median rank (1 is first) of the true listings for their dogs. */
  medianRank: number
  /**
   * Per dog, the mean number of listings that are not one of its true ones banded strong. Every
   * dog counts, also one with no true listing. Null for a matcher that gives no bands.
   */
  otherStrong: number | null
  /** The same for possible. */
  otherPossible: number | null
  /** How many true listings were banded strong, possible and weak. Null for a matcher that gives no bands. */
  trueBands: Record<Band, number> | null
}

const round = (n: number) => Math.round(n * 10_000) / 10_000

function median(values: number[]): number {
  if (values.length === 0) return 0
  const s = [...values].sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  return s.length % 2 === 1 ? (s[mid] as number) : ((s[mid - 1] as number) + (s[mid] as number)) / 2
}

/** Runs the matcher for every dog and scores where its true listings landed, and what its bands said. */
export function measure(set: EvalSet, matcher: Matcher): Figures {
  const ranks: number[] = []
  const others: Record<Band, number> = { strong: 0, possible: 0, weak: 0 }
  const truths: Record<Band, number> = { strong: 0, possible: 0, weak: 0 }
  let banded = false
  for (const dog of set.dogs) {
    const wanted = new Set(set.truth.filter((t) => t.dogId === dog.id).map((t) => t.listingId))
    const order = matcher(dog, set.listings)
    for (const r of order) {
      if (r.band === undefined) continue
      banded = true
      if (wanted.has(r.listingId)) truths[r.band]++
      else others[r.band]++
    }
    const place = new Map(order.map((r, i) => [r.listingId, i + 1]))
    // A true listing the matcher left out ranks last.
    for (const id of wanted) ranks.push(place.get(id) ?? set.listings.length)
  }
  const share = (k: number) => (ranks.length === 0 ? 0 : ranks.filter((r) => r <= k).length / ranks.length)
  const perDog = (n: number) => (set.dogs.length === 0 ? 0 : round(n / set.dogs.length))
  return {
    seed: set.seed,
    dogs: set.dogs.length,
    listings: set.listings.length,
    trueListings: ranks.length,
    recallAt5: round(share(5)),
    recallAt20: round(share(20)),
    medianRank: median(ranks),
    otherStrong: banded ? perDog(others.strong) : null,
    otherPossible: banded ? perDog(others.possible) : null,
    trueBands: banded ? truths : null,
  }
}

/** What `pnpm eval:match --json` prints, and baseline.json holds for the defaults: the matcher beside the baseline. */
export function report(set: EvalSet, now: string) {
  return {
    matcher: { matcher: 'scoreListing', ...measure(set, scoredAt(now)) },
    baseline: { matcher: 'newest-first', ...measure(set, newestFirst) },
  }
}
