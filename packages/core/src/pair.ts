import { z } from 'zod'
import { Listing } from './listing.ts'
import { Instant } from './time.ts'
import { PairVerdict } from './verdict.ts'

// A pair is one lost post scored against one other listing, as a ranking and never an
// identification (ADR-0008). Only a likely pair is kept: a weak or set-aside one is not stored.

/** How strong a kept pair is. A weak pair is never stored, so it has no band here. */
export const PairBand = z.enum(['strong', 'possible'])
export type PairBand = z.infer<typeof PairBand>

export const Pair = z.object({
  /** The lost post that is searched for. */
  lostListingId: z.number().int().positive(),
  /** The listing that might be that dog. Never a lost post itself. */
  listingId: z.number().int().positive(),
  /** From 0 to 1, used for ordering and never shown. */
  score: z.number().min(0).max(1),
  band: PairBand,
  /** Plain-word sentences. */
  reasons: z.array(z.string().min(1).max(500)).max(20),
  computedAt: Instant,
})
export type Pair = z.infer<typeof Pair>

/**
 * A pair with its two listings, as the Lost posts page shows it, and the verdict of whoever compared
 * them (ADR-0012), or null when nobody has, or a photo changed since.
 */
export const PairedListings = z.object({
  pair: Pair,
  lost: Listing,
  listing: Listing,
  verdict: PairVerdict.nullable().default(null),
})
export type PairedListings = z.infer<typeof PairedListings>

/** The last pairing run: when it ran and what it did. */
export const PairRun = z.object({
  ranAt: Instant,
  /** Lost posts searched. */
  lostPosts: z.number().int().min(0),
  /** Scorings done: every lost post against every other listing. */
  compared: z.number().int().min(0),
  /** Pairs kept: strong or possible, and not set aside. */
  kept: z.number().int().min(0),
})
export type PairRun = z.infer<typeof PairRun>

/** How many pairs held carry each verdict (ADR-0012). */
export const VerdictCounts = z.object({
  ruledOut: z.number().int().min(0),
  maybe: z.number().int().min(0),
  likely: z.number().int().min(0),
})
export type VerdictCounts = z.infer<typeof VerdictCounts>

/** Which page of a list this is, from 1, and how many there are: always at least one. */
export const ListPage = z.object({ at: z.number().int().min(1), of: z.number().int().min(1) })
export type ListPage = z.infer<typeof ListPage>

/**
 * The most lost posts one page of the answer holds. The cap is by lost post, never by pair: each
 * lost post in an answer comes with every one of its pairs, so none is cut off part-way.
 */
export const MAX_LOST_POSTS_LISTED = 50

/** The answer of `GET /api/pairs`, and of `POST /api/pairs` after it ran the pairing again. */
export const PairList = z.object({
  /**
   * Every pair of one page of lost posts, at most `MAX_LOST_POSTS_LISTED` of them, grouped by lost
   * post. A lost post's pairs come by verdict (likely, maybe, not compared, then ruled out when
   * asked for), best first within each, and the lost posts in the order of their first pair.
   */
  items: z.array(PairedListings),
  /** What is held right now. */
  counts: z.object({
    /** Lost posts that are searched: kind `lost`, still at their source, not known to be another animal. */
    lostPosts: z.number().int().min(0),
    /** Listings they are searched against: every kind but `lost`. */
    others: z.number().int().min(0),
    /** Pairs stored, less the ruled-out ones. */
    pairs: z.number().int().min(0),
    /** Lost posts with at least one pair stored that is not ruled out. */
    pairedLostPosts: z.number().int().min(0),
  }),
  /** Null until the pairing has run once. */
  lastRun: PairRun.nullable(),
  /**
   * The pairs held, by verdict (ADR-0012). A ruled-out pair is never in the counts above, and is in
   * the items only when asked for.
   */
  verdicts: VerdictCounts.default({ ruledOut: 0, maybe: 0, likely: 0 }),
  /** Which page of lost posts this is, from 1, and how many there are: always at least one. */
  page: ListPage.default({ at: 1, of: 1 }),
})
export type PairList = z.infer<typeof PairList>
