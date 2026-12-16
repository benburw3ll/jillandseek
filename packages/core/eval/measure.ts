import type { Dog } from '../src/dog.ts'
import type { Listing } from '../src/listing.ts'
import { scorePair } from '../src/match/pair.ts'
import { rankScored, scoreListing } from '../src/match/score.ts'
import type { Band } from '../src/match.ts'
import type { EvalSet } from './generate.ts'
import type { MetroSet } from './metro.ts'

// How well a matcher ranks the true listings of the synthetic set (#18), and how much its bands
// claim (#77). Recall at 20 is one of the purpose ADR's four measures (ADR-0001 point 2).

/** One listing as a matcher ranks it: its id, and its band when the matcher gives bands. */
export type Ranked = { listingId: number; band?: Band }

/** A matcher ranks every listing for one dog, best first. */
export type Matcher = (dog: Dog, listings: readonly Listing[]) => Ranked[]

/** A matcher ranks every other listing for one lost post, best first (ADR-0008). */
export type PairMatcher = (lost: Listing, others: readonly Listing[]) => Ranked[]

/** The trivial baseline: newest first, by when the post was made (or first read), ties by id. It gives no bands. */
export const newestFirst = (_search: unknown, listings: readonly Listing[]): Ranked[] =>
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

/** The pairing at a fixed "now": every other listing scored against the lost post, best first, set-aside ones last. A likely pair is one it keeps. */
export const pairedAt =
  (now: string): PairMatcher =>
  (lost, others) =>
    rankScored(others.map((l) => ({ listingId: l.id, ...scorePair(lost, l, now) }))).map((s) => ({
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

/** How a matcher ranks and bands the dense metro part (#100): where the true pairs land, and how many likely pairs each lost post gets. */
export type PairFigures = {
  seed: number
  lostPosts: number
  others: number
  truePairs: number
  recallAt5: number
  recallAt20: number
  medianRank: number
  /** Per lost post, the likely pairs (strong or possible), true or not: the mean and the median. Null for a matcher that gives no bands. */
  likelyPerLostPost: number | null
  likelyMedian: number | null
  /** The share of lost posts with three likely pairs or fewer, and with none. */
  threeOrFewer: number | null
  none: number | null
  /** Per lost post, the other listings that are not its true ones banded strong, and possible. */
  otherStrong: number | null
  otherPossible: number | null
  trueBands: Record<Band, number> | null
}

/** Runs a pair matcher for every lost post of the metro part, and scores where its true pairs landed and what its bands said. */
export function measurePairs(set: MetroSet, matcher: PairMatcher): PairFigures {
  const ranks: number[] = []
  const likely: number[] = []
  const others: Record<Band, number> = { strong: 0, possible: 0, weak: 0 }
  const truths: Record<Band, number> = { strong: 0, possible: 0, weak: 0 }
  let banded = false
  for (const lost of set.lost) {
    const wanted = new Set(set.truth.filter((t) => t.lostId === lost.id).map((t) => t.listingId))
    const order = matcher(lost, set.others)
    let n = 0
    for (const r of order) {
      if (r.band === undefined) continue
      banded = true
      if (r.band !== 'weak') n++
      if (wanted.has(r.listingId)) truths[r.band]++
      else others[r.band]++
    }
    likely.push(n)
    const place = new Map(order.map((r, i) => [r.listingId, i + 1]))
    for (const id of wanted) ranks.push(place.get(id) ?? set.others.length)
  }
  const share = (k: number) => (ranks.length === 0 ? 0 : ranks.filter((r) => r <= k).length / ranks.length)
  const posts = set.lost.length
  const perPost = (n: number) => (posts === 0 ? 0 : round(n / posts))
  const ofPosts = (test: (n: number) => boolean) => (posts === 0 ? 0 : round(likely.filter(test).length / posts))
  return {
    seed: set.seed,
    lostPosts: posts,
    others: set.others.length,
    truePairs: ranks.length,
    recallAt5: round(share(5)),
    recallAt20: round(share(20)),
    medianRank: median(ranks),
    likelyPerLostPost: banded ? perPost(likely.reduce((a, b) => a + b, 0)) : null,
    likelyMedian: banded ? median(likely) : null,
    threeOrFewer: banded ? ofPosts((n) => n <= 3) : null,
    none: banded ? ofPosts((n) => n === 0) : null,
    otherStrong: banded ? perPost(others.strong) : null,
    otherPossible: banded ? perPost(others.possible) : null,
    trueBands: banded ? truths : null,
  }
}

/** What `pnpm eval:match --json` prints, and baseline.json holds for the defaults: the matcher beside the baseline. */
export function report(set: EvalSet, metro: MetroSet, now: string) {
  return {
    matcher: { matcher: 'scoreListing', ...measure(set, scoredAt(now)) },
    baseline: { matcher: 'newest-first', ...measure(set, newestFirst) },
    metro: {
      matcher: { matcher: 'scorePair', ...measurePairs(metro, pairedAt(now)) },
      baseline: { matcher: 'newest-first', ...measurePairs(metro, newestFirst) },
    },
  }
}
