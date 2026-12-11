import { z } from 'zod'
import { Listing } from './listing.ts'
import { Instant } from './time.ts'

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

/** A pair with its two listings, as the Lost posts page shows it. */
export const PairedListings = z.object({ pair: Pair, lost: Listing, listing: Listing })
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

/**
 * The most lost posts one answer holds. The cap is by lost post, never by pair: each lost post
 * in an answer comes with every one of its pairs, so none is cut off part-way.
 */
export const MAX_LOST_POSTS_LISTED = 50

/** The answer of `GET /api/pairs`, and of `POST /api/pairs` after it ran the pairing again. */
export const PairList = z.object({
  /**
   * Every pair of the lost posts with the best pairs, at most `MAX_LOST_POSTS_LISTED` of them,
   * grouped by lost post: the lost posts ordered by their best pair, each one's pairs best first.
   */
  items: z.array(PairedListings),
  /** What is held right now. */
  counts: z.object({
    /** Lost posts that are searched: kind `lost`, still at their source, not known to be another animal. */
    lostPosts: z.number().int().min(0),
    /** Listings they are searched against: every kind but `lost`. */
    others: z.number().int().min(0),
    /** Pairs stored. */
    pairs: z.number().int().min(0),
    /** Lost posts with at least one pair stored. */
    pairedLostPosts: z.number().int().min(0),
  }),
  /** Null until the pairing has run once. */
  lastRun: PairRun.nullable(),
})
export type PairList = z.infer<typeof PairList>
