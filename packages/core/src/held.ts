import { z } from 'zod'
import { Listing } from './listing.ts'
import { ListPage, PairedListings, PairRun, VerdictCounts } from './pair.ts'
import { minnesotaDay } from './paste/read.ts'
import type { Instant } from './time.ts'
import type { PairVerdict } from './verdict.ts'

// The dogs a pound holds now (#105). A dog at a pound has days, not weeks: once its stray hold
// ends it can be adopted out, so the contact sheet can start from it, with every lost dog that
// fits beside it. Which dogs are held is read here from what a listing already says, by rule and
// never by guess: a post that doesn't say who has the dog is not held. Pure: the time is passed in.

/** Who has a found dog, as its post's words say. */
export const Keeper = z.enum(['pound', 'shelter', 'police', 'vet'])
export type Keeper = z.infer<typeof Keeper>

/** Who holds a held dog: `its-source` is a pound's own list of its strays, or else the keeper a found post names. */
export const HeldBy = z.enum(['its-source', ...Keeper.options])
export type HeldBy = z.infer<typeof HeldBy>

// The words for each keeper. "Rescue" is left out: "we rescued him" says the finder has him.
const KEEPERS: readonly (readonly [Keeper, RegExp])[] = [
  ['pound', /\b(?:pound|impound(?:ed)?|animal control|animal care (?:and|&) control|animal services|macc)\b/],
  ['shelter', /\b(?:shelter|humane society|ahs)\b/],
  ['police', /\b(?:police|sheriff(?:'s)?|deput(?:y|ies))\b/],
  ['vet', /\b(?:vet|vets|veterinarian|veterinary|animal hospital)\b/],
]

const OBJECT = '(?:him|her|it|them|the dog|this dog|the pup|this pup)'
/** Words that say a keeper has the dog now. */
const HAS_IT = new RegExp(
  [
    `\\b(?:is|are) (?:now |currently |still )?(?:at|with|in)\\b`,
    '\\b(?:now|currently|still) (?:at|with)\\b',
    '\\bbeing (?:held|kept|boarded|cared for)\\b',
    '\\b(?:held|kept) (?:at|by)\\b',
    '\\b(?:staying|boarding) (?:at|with)\\b',
    `\\bin (?:the )?(?:care|custody) of\\b`,
    `\\b(?:has|have) ${OBJECT}`,
    `\\bdropped (?:${OBJECT} )?off\\b`,
    `\\bleft ${OBJECT} (?:at|with)\\b`,
  ].join('|'),
)
/** A clause that opens with where. */
const AT_ONLY = /^\W*(?:now |currently |still )?(?:at|with)\b/
/** Words that say the dog was taken to a keeper, which a pound, a shelter or the police then holds. */
const TAKEN = new RegExp(
  `\\b(?:taken|took|brought|transferred|surrendered|impounded)\\b|\\bturned (?:${OBJECT} )?(?:in|over)\\b|\\bhanded (?:${OBJECT} )?over\\b|\\bpicked (?:${OBJECT} )?up\\b`,
)
/** A clause that says what didn't or may happen, or what is wished, says nothing about who has the dog. */
const NOT_SO =
  /\b(?:not|no|never|nobody|cannot|will|would|could|should|going to|gonna|if|unless|until|before|rather than|instead of|plan|planning|want|wants|wanted|hope|hoping|try|trying|need to|have to|may|might)\b|n't\b/
/** A clause about a chip scan: a vet or the police scanning a dog keeps nothing. */
const SCAN = /\b(?:scan|scanned|scanning|chip|chipped|microchip|microchipped)\b/
/** Words that say the finder has the dog. */
const FINDER_HAS = new RegExp(
  `\\bwith (?:me|us)\\b|\\bat (?:my|our) (?:house|home|place|apartment)\\b|\\b(?:i|we) (?:still )?(?:have|kept|am keeping|are keeping) ${OBJECT}|\\bin (?:my|our) (?:care|custody|possession)\\b|\\bsafe with (?:me|us)\\b|\\bfostering\\b|\\b(?:my|our) (?:yard|garage|porch)\\b`,
)

/** A text's clauses, lower case: sentences, cut again at commas and at "but", "so" and the like. */
function clausesOf(words: string): string[] {
  return words
    .toLowerCase()
    .replace(/[’`]/g, "'")
    .split(/[.!?;:\n]+|,|\b(?:but|so|and then|because|although|though|however)\b/)
    .map((c) => c.replace(/\s+/g, ' ').trim())
    .filter((c) => c !== '')
}

type Named = { who: Keeper; at: number; end: number }

/** Each keeper a clause names, in the order it names them. */
function keepersIn(clause: string): Named[] {
  const named: Named[] = []
  for (const [who, words] of KEEPERS) {
    for (const m of clause.matchAll(new RegExp(words.source, 'g'))) {
      named.push({ who, at: m.index, end: m.index + m[0].length })
    }
  }
  return named.sort((a, b) => a.at - b.at)
}

/**
 * Who has the dog, as one clause says: the last keeper it names when it says one has the dog now;
 * when it says the dog was taken, the keeper it was taken to, or the keeper who took it. A vet
 * holds a dog a pound, a shelter or the police took there (a county may hold its strays at a vet),
 * but not one the finder only brought in.
 */
function keeperInClause(clause: string): Keeper | null {
  const named = keepersIn(clause).filter(({ who }) => !((who === 'vet' || who === 'police') && SCAN.test(clause)))
  if (named.length === 0) return null
  const last = named.at(-1) as Named
  if (HAS_IT.test(clause)) return last.who
  // "At Quux Animal Services", a clause of its own: where the dog is, with the verb left out.
  if (AT_ONLY.test(clause) && /^\W*$/.test(clause.slice(last.end))) return last.who
  const taken = TAKEN.exec(clause)
  if (taken === null) return null
  const to = named.filter(({ at }) => at > taken.index).at(-1)?.who
  const by = named.filter(({ at }) => at < taken.index).at(-1)?.who
  if (to === 'vet') return by !== undefined && by !== 'vet' ? 'vet' : null
  return to ?? (by === 'vet' ? null : (by ?? null))
}

/** The line a saved post keeps its holder in (`listingOfPost`): the saver's own answer to who has the dog. */
const HELD_BY = /^held by:[ \t]*(\S.*)$/im
/** A holder who is the finder, whoever else the line names after. */
const FINDER_HOLDS = /^(?:the )?finder\b|\bfinder's (?:home|house|place|yard|garage)\b/

/** A keeper who was told of the dog, or a holder nobody knows. */
const ONLY_TOLD = /\b(?:unknown|called|contacted|notified|told|reported|alerted)\b/

/** Who the "Held by" line names, `finder` when it is the finder, or null with no such line or no keeper in it. */
function keeperInHeldBy(words: string): Keeper | 'finder' | null {
  const line = HELD_BY.exec(words)?.[1]?.toLowerCase().replace(/[’`]/g, "'")
  if (line === undefined) return null
  if (FINDER_HOLDS.test(line) || FINDER_HAS.test(line)) return 'finder'
  // A keeper the line only mentions, one that was called or that scanned the dog, holds nothing.
  if (NOT_SO.test(line) || SCAN.test(line) || ONLY_TOLD.test(line)) return null
  return keeperInClause(line) ?? keepersIn(line)[0]?.who ?? null
}

/**
 * Who has a found dog, as its post's words say: a pound, a shelter, the police or a vet, from the
 * last clause that says one has it now, or that it was taken to one or by one. Null when the words
 * don't say, when they say the finder has it, or when they say it only of what didn't or may
 * happen: unknown stays unknown. A saved post's "Held by" line answers before its other words.
 */
export function keeperInWords(words: string | null | undefined): Keeper | null {
  if (words === null || words === undefined) return null
  const said = keeperInHeldBy(words)
  if (said !== null) return said === 'finder' ? null : said
  let keeper: Keeper | null = null
  for (const clause of clausesOf(words)) {
    if (NOT_SO.test(clause)) continue
    if (FINDER_HAS.test(clause)) return null
    keeper = keeperInClause(clause) ?? keeper
  }
  return keeper
}

const DAY_MS = 24 * 60 * 60 * 1000

/** Whole days from one moment's day to another's, on Minnesota's calendar; never below 0. */
export function daysBetween(from: Instant, to: Instant): number {
  const day = (at: Instant) => Date.parse(`${minnesotaDay(at)}T00:00:00.000Z`)
  return Math.max(0, Math.round((day(to) - day(from)) / DAY_MS))
}

/** A dog held now, and since how many days: from its intake or found day, or null when no day is known. */
export type Held = { heldBy: HeldBy; daysHeld: number | null }

/**
 * Whether a pound or the like holds this dog now: a shelter stray still at its source, or a found
 * post still open whose words say a pound, a shelter, the police or a vet has it. A listing that
 * left its source, a reunited one, another animal and any other kind is not held. `now` is the time
 * of the answer.
 */
export function heldOf(
  listing: Pick<Listing, 'kind' | 'species' | 'goneAt' | 'reunitedAt' | 'postedAt' | 'text'>,
  now: Instant,
): Held | null {
  if (listing.goneAt !== null || (listing.reunitedAt ?? null) !== null || listing.species === 'other') return null
  const daysHeld = listing.postedAt === null ? null : daysBetween(listing.postedAt, now)
  if (listing.kind === 'shelter-stray') return { heldBy: 'its-source', daysHeld }
  if (listing.kind !== 'found') return null
  const keeper = keeperInWords(listing.text)
  return keeper === null ? null : { heldBy: keeper, daysHeld }
}

/** A held dog: its listing, who holds it and since how many days. */
export const HeldDog = z.object({
  listing: Listing,
  heldBy: HeldBy,
  daysHeld: z.number().int().min(0).nullable(),
})
export type HeldDog = z.infer<typeof HeldDog>

/**
 * The days a hold is recent: a pound's stray held this long or less is in the holds that end
 * soonest, and a found post posted longer ago may tell of a dog that has left whoever had it.
 */
export const RECENT_HOLD_DAYS = 10

/**
 * Whether a found post's dog may have left whoever its words say had it: the post is older than
 * `RECENT_HOLD_DAYS`. A pound's own list says when its dog leaves, so its stray never may have.
 */
export function mayHaveLeft(held: Pick<HeldDog, 'heldBy' | 'daysHeld'>): boolean {
  return held.heldBy !== 'its-source' && held.daysHeld !== null && held.daysHeld > RECENT_HOLD_DAYS
}

/** The order of the held dogs, in one sentence: the words over the list and `posts:pairs --held` say it. */
export const HELD_ORDER_WORDS =
  'A dog with a pair called likely or maybe comes first, then an adopter waiting, then the holds that end soonest, and last a found post that may have left.'

/** A held dog's row, as far as its place in the order goes: the dog and its pairs' verdicts. */
type Ranked = { held: HeldDog; pairs: readonly { verdict?: PairVerdict | null }[] }

/**
 * Where a held dog stands in the order of urgency (#105), as numbers compared in turn, lowest first:
 * a pair called likely, then maybe, as the pairs by lost post go; then an adopter waiting; then the
 * recent holds (`RECENT_HOLD_DAYS` days or fewer, on a pound's list or in a found post's words),
 * longest held first, since these end soonest; then a
 * dog still on its pound's own list and held longer, the adoptable list (#102) first, longest held
 * first, an unknown day last; and last a found post that may have left, newest first, an unknown
 * day last.
 */
export function urgencyOf({ held, pairs }: Ranked): number[] {
  const verdicts = pairs.map((p) => p.verdict?.verdict)
  const seen = verdicts.includes('likely') ? 0 : verdicts.includes('maybe') ? 1 : 2
  const adoptable = held.listing.adoptable ?? null
  const days = held.daysHeld
  if (adoptable?.pending) return [seen, 0, 0]
  if (days !== null && days <= RECENT_HOLD_DAYS) return [seen, 1, -days]
  if (held.heldBy !== 'its-source') return [seen, 4, days ?? Number.MAX_SAFE_INTEGER]
  return [seen, adoptable === null ? 3 : 2, days === null ? 1 : -days]
}

/** The order of urgency (`urgencyOf`), then the oldest listing. */
export function byUrgency(a: Ranked, b: Ranked): number {
  const [x, y] = [urgencyOf(a), urgencyOf(b)]
  for (const [i, n] of x.entries()) if (n !== y[i]) return n - (y[i] ?? 0)
  return a.held.listing.id - b.held.listing.id
}

// Minnesota's law makes a pound hold a stray at least five of its business days (Minn. Stat.
// 346.47, read on 2026-12-16). Days held are counted on the calendar, so five of them can still be
// inside the hold: the line says what the law's shortest hold is, never when this dog's hold ends.

/** The fewest days the law lets a pound hold a stray (Minn. Stat. 346.47), in business days. */
export const SHORTEST_HOLD_DAYS = 5

/**
 * What a held dog's row may add about the law's hold, once the days held reach five: when a
 * pound's stray can go. Null before, for a dog with no known day, for a dog a pound does not
 * hold, since the law's hold is a pound's, and for a found post that may have left.
 */
export function shortestHoldLine(held: Pick<HeldDog, 'heldBy' | 'daysHeld'>): string | null {
  if ((held.heldBy !== 'its-source' && held.heldBy !== 'pound') || mayHaveLeft(held)) return null
  if (held.daysHeld === null || held.daysHeld < SHORTEST_HOLD_DAYS) return null
  return "The law's shortest hold is five business days."
}

/** The most held dogs one page of the answer holds, each with every one of its pairs. */
export const MAX_HELD_DOGS_LISTED = 50

/**
 * One held dog and its pairs: the lost posts that might be it, by verdict (likely, maybe, not
 * compared, then ruled out when asked for), best first within each.
 */
export const HeldRow = z.object({ held: HeldDog, pairs: z.array(PairedListings) })
export type HeldRow = z.infer<typeof HeldRow>

/** The answer of `GET /api/pairs?by=held` (#105). Scores and bands are the pairs' own (ADR-0008). */
export const HeldPairList = z.object({
  by: z.literal('held'),
  /**
   * One page of the held dogs with a pair that is not ruled out, most urgent first, at most
   * `MAX_HELD_DOGS_LISTED` of them.
   */
  rows: z.array(HeldRow),
  counts: z.object({
    /** Dogs held now: a dog held twice (a sameAs, or one link) counts once. */
    held: z.number().int().min(0),
    /** Held dogs with at least one pair that is not ruled out. */
    heldPaired: z.number().int().min(0),
    /** Lost posts that are searched. */
    lostPosts: z.number().int().min(0),
    /** The held dogs' pairs, less the ruled-out ones. */
    pairs: z.number().int().min(0),
  }),
  /** Null until the pairing has run once. */
  lastRun: PairRun.nullable(),
  /** The held dogs' pairs by verdict. A ruled-out pair is in the rows only when asked for. */
  verdicts: VerdictCounts,
  /** Which page of held dogs this is. */
  page: ListPage,
})
export type HeldPairList = z.infer<typeof HeldPairList>
