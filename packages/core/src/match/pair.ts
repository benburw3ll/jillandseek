import type { Listing } from '../listing.ts'
import { type Scored, type Search, scoreListing } from './score.ts'

// A lost post searched against the other listings (ADR-0008): the same matcher, given a search
// built from the post. Pure, like the matcher: the listings and the time are arguments.

/**
 * A lost post is written after the dog went missing, so a listing dated up to this many days
 * before it is not set aside as dated before it (ADR-0008 point 3).
 */
export const PAIR_BEFORE_GRACE_DAYS = 7

/**
 * The search a lost post makes: its time is when it was posted (when a sweep first read it, if
 * it gives no date), and its place, traits and marks (read from its words) are its own.
 */
export function searchOfLostPost(lost: Listing): Search {
  return {
    lastSeenAt: lost.postedAt ?? lost.firstSeenAt,
    lat: lost.lat,
    lon: lost.lon,
    placePrecision: lost.placePrecision,
    traits: lost.traits,
    marks: lost.text,
  }
}

/** Scores one other listing against one lost post at `now`, with reasons that name the lost post. */
export function scorePair(lost: Listing, other: Listing, now: string): Scored {
  return scoreListing(searchOfLostPost(lost), other, now, {
    beforeGraceDays: PAIR_BEFORE_GRACE_DAYS,
    lostPost: true,
  })
}

/** Only a likely pair is kept: strong or possible, and nothing sets it aside (ADR-0008 point 4). */
export function keepsPair(s: Scored): boolean {
  return s.setAside === null && s.band !== 'weak'
}
