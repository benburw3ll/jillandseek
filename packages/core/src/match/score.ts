import type { Dog } from '../dog.ts'
import type { Listing } from '../listing.ts'
import type { Band, SetAsideReason } from '../match.ts'
import { distanceKm } from '../towns.ts'
import type { Age, PlacePrecision, Sex, Size } from '../traits.ts'
import { MARK_WORDS, readMarks } from './marks.ts'
import { lightSwapOf, lookalikeOf, readBreeds, readColors } from './words.ts'

// The matcher (#19): one listing scored against one search, as a ranking and never an
// identification (ADR-0001 point 3). A search is a dog the owner entered, or a lost post searched
// against the other listings (ADR-0008). Pure: no I/O, no clock reads, no model calls (ADR-0006).
//
// Each part adds evidence. A part that agrees adds points, one that contradicts takes some away,
// and a part that is unknown on either side adds nothing: exactly the same as not comparing it
// at all, so an unknown trait, place or date never lowers a score (ADR-0005 point 4). The score
// is the evidence squashed to 0 to 1, for ordering only, and never shown.

const DAY_MS = 24 * 60 * 60 * 1000

/** How long a source keeps a stray after its listing leaves, in days, unless the caller says. */
export const KEEPS_STRAYS_DAYS = 7
/**
 * A post dated this many days or less before the last-seen time is not set aside, unless the
 * caller says: dates are often day-only.
 */
const BEFORE_GRACE_DAYS = 1

/** The most points each part can add. Contradictions take away less than agreement adds. */
const WEIGHT = {
  time: 2,
  lateOff: 0.5,
  distance: 3,
  farOff: 0.5,
  breed: 2,
  breedAlike: 0.75,
  breedOff: 1,
  breedOffMix: 0.5,
  color: 1.5,
  colorOff: 0.75,
  size: 0.75,
  sizeOff: 0.75,
  sex: 0.5,
  sexOff: 0.75,
  age: 0.5,
  ageOff: 0.75,
  /** Each telling mark both sides name (#96), at most `MOST_MARKS` of them. Never taken away. */
  mark: 1,
} as const
/** The most shared marks that add points: past two, more say little more. */
const MOST_MARKS = 2
const MAX =
  WEIGHT.time -
  WEIGHT.lateOff +
  WEIGHT.distance -
  WEIGHT.farOff +
  WEIGHT.breed +
  WEIGHT.color +
  WEIGHT.size +
  WEIGHT.sex +
  WEIGHT.age +
  WEIGHT.mark
const MIN = -(
  WEIGHT.lateOff +
  WEIGHT.farOff +
  WEIGHT.breedOff +
  WEIGHT.colorOff +
  WEIGHT.sizeOff +
  WEIGHT.sexOff +
  WEIGHT.ageOff
)

/**
 * The evidence a band needs. A set-aside match is always weak, and so is one the look does not
 * carry (`bandOf`); a weak one is still shown. Possible is above what place and time can give
 * alone, even between two points on a map (#100): they say where and when, never which dog.
 */
const STRONG_AT = 5.5
const POSSIBLE_AT = 4.5
/**
 * The points the look (breed, colour, size, sex, age and shared marks) must add for any band
 * above weak: as much as a breed that agrees (#100).
 */
const LOOK_AT = 2

/** How many kilometres a place given only as a postal code, a town or a county may be off by. */
const SLACK_KM: Record<PlacePrecision, number> = { point: 0, zip: 2, town: 3, county: 25, unknown: 0 }

/** The share of the distance points a place known this roughly can earn for being near. */
const NEAR_SHARE: Record<PlacePrecision, number> = { point: 1, zip: 0.9, town: 0.8, county: 0.35, unknown: 0 }

/** The places fine enough to tell a street away from across the city. */
const FINE: ReadonlySet<PlacePrecision> = new Set(['point', 'zip'])
/** The part of the nearness that is for being close, between two fine places, and how fast it goes. */
const CLOSE_PART = 0.4
const CLOSE_KM = 3

export type Scored = {
  /** From 0 to 1, for ordering only. Never shown. */
  score: number
  band: Band
  /** Plain-word sentences, at least one. */
  reasons: string[]
  setAside: SetAsideReason | null
}

/**
 * What a listing is scored against: the only parts of a dog the matcher reads. A `Dog` is one,
 * and a lost post makes one (`searchOfLostPost`). `marks` are words the telling marks are read
 * from (#96): a dog's marks, or a lost post's own words.
 */
export type Search = Pick<Dog, 'lastSeenAt' | 'lat' | 'lon' | 'placePrecision' | 'traits'> & {
  marks?: string | null
}

export type ScoreOptions = {
  /** How long the listing's source keeps a stray, in days. */
  keepsStraysDays?: number
  /** How long before the search's time a listing may be dated without being set aside, in days. 1 unless said. */
  beforeGraceDays?: number
  /**
   * The search was built from a lost post (ADR-0008 point 3): its time is when the post was
   * written, not when anyone saw the dog, so the reasons name the lost post and never say
   * "last seen".
   */
  lostPost?: boolean
}

/** How a scoring reads: the grace before the search's time, and whose search it is. */
type How = { graceMs: number; lostPost: boolean }

type Part = { points: number; reason: string | null }

const SIZE_ORDER: Record<Size, number> = { small: 0, medium: 1, large: 2, unknown: -1 }
const AGE_ORDER: Record<Age, number> = { puppy: 0, young: 1, adult: 2, senior: 3, unknown: -1 }

function pronoun(sex: Sex): string {
  return sex === 'female' ? 'she' : sex === 'male' ? 'he' : 'the dog'
}

/**
 * The search's time, as a reason names it: "she was last seen" for a dog, "the lost post" for a
 * lost post. A lost post's own sex never makes a pronoun.
 */
function searchTime(search: Search, how: How): string {
  return how.lostPost ? 'the lost post' : `${pronoun(search.traits.sex)} was last seen`
}

function capital(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`
}

/** "3 days", "2 weeks": how a reason says a span. */
function span(ms: number): string {
  const days = Math.floor(ms / DAY_MS)
  if (days < 14) return plural(days, 'day')
  return plural(Math.floor(days / 7), 'week')
}

/** What a listing's kind did, as the verb a reason starts with. */
function verb(listing: Listing): string {
  switch (listing.kind) {
    case 'found':
      return 'Found'
    case 'shelter-stray':
      return 'Taken in'
    case 'sighting':
      return 'Seen'
    default:
      return 'Posted'
  }
}

/** When the listing says it happened: when it was posted, or first read when it gives no date. */
const listingTime = (l: Listing) => Date.parse(l.postedAt ?? l.firstSeenAt)

function timePart(search: Search, listing: Listing, how: How): Part {
  const gap = listingTime(listing) - Date.parse(search.lastSeenAt)
  // Dated before the dog went missing: set aside, and its own reason says so.
  if (gap < -how.graceMs) return { points: 0, reason: null }
  // A post with no date of its own is not compared on time: when a sweep first read it says
  // nothing about when the dog was found or seen.
  if (listing.postedAt === null) return { points: 0, reason: 'The post gives no date, so time was not compared' }
  // Dated a little before the search's time, inside the grace, keeps full points.
  const after = Math.max(0, gap)
  // Decays over weeks: a post two weeks after the dog went missing keeps about half its points.
  // A much later one takes a little away (down to -lateOff), so a post with no date never ranks
  // below a late one.
  const points = WEIGHT.time * Math.exp(-after / (20 * DAY_MS)) - WEIGHT.lateOff
  const mark = searchTime(search, how)
  // More than a day before is only reached with a grace longer than a day (a lost post's search).
  const when =
    gap < -DAY_MS
      ? `${span(-gap)} before ${mark}`
      : after < DAY_MS
        ? `within a day of ${how.lostPost ? mark : `when ${mark}`}`
        : `${span(after)} after ${mark}`
  return { points, reason: `Posted ${when}` }
}

function distancePart(search: Search, listing: Listing, how: How): Part {
  if (search.lat === null || search.lon === null) {
    return {
      points: 0,
      reason: how.lostPost
        ? 'The lost post gives no place that can be placed on a map, so distance was not compared'
        : `Where ${pronoun(search.traits.sex)} was last seen can't be placed on a map, so distance was not compared`,
    }
  }
  if (listing.lat === null || listing.lon === null) {
    return { points: 0, reason: 'The post gives no place that can be placed on a map, so distance was not compared' }
  }
  const km = distanceKm({ lat: search.lat, lon: search.lon }, { lat: listing.lat, lon: listing.lon })
  const slack = SLACK_KM[search.placePrecision] + SLACK_KM[listing.placePrecision]
  // Two places known only by their town say less than two points on a map: every post in a big
  // town is "0 km" from every dog last seen there. So the nearness a rough place can add is
  // capped by the rougher of the two.
  const sure = Math.min(NEAR_SHARE[search.placePrecision], NEAR_SHARE[listing.placePrecision])
  // Decays with kilometres: about half the points at 15 km past the slack. A far place takes a
  // little away (down to -farOff), so a listing with no place never ranks below a far one.
  const off = Math.max(0, km - slack)
  // Most lost dogs are found very near home (ADR-0013 point 6). So between two places known finer
  // than a town, part of the points is for being close: it is gone a few kilometres past the slack.
  const fine = FINE.has(search.placePrecision) && FINE.has(listing.placePrecision)
  const near = fine
    ? (1 - CLOSE_PART) * Math.exp(-off / 22) + CLOSE_PART * Math.exp(-off / CLOSE_KM)
    : Math.exp(-off / 22)
  const points = WEIGHT.distance * sure * near - WEIGHT.farOff
  const from = how.lostPost
    ? 'where the lost post says the dog went missing'
    : `where ${pronoun(search.traits.sex)} was last seen`
  // Neither place is finer than an area and both are the same one: a distance would be made up.
  if (km < 1 && search.placePrecision !== 'point' && listing.placePrecision !== 'point') {
    const either = [search.placePrecision, listing.placePrecision]
    const area = either.includes('county') ? 'county' : either.includes('town') ? 'town' : 'postal code'
    return { points, reason: `The same ${area} as ${from}` }
  }
  // Between two points the distance is measured. A place known by an area is measured
  // from its middle, so the number is only about right, and the reason says so.
  const rough = search.placePrecision !== 'point' || listing.placePrecision !== 'point'
  const where = km < 1 ? 'less than 1 km' : `${rough ? 'about ' : ''}${Math.round(km)} km`
  return { points, reason: `${verb(listing)} ${where} from ${from}` }
}

function breedPart(dog: Search, listing: Listing): Part {
  const mine = readBreeds(dog.traits.breeds)
  const theirs = readBreeds(listing.traits.breeds)
  const said = listing.traits.breeds.join(', ')
  if (mine.families.size === 0 || theirs.families.size === 0) {
    return { points: 0, reason: listing.traits.breeds.length === 0 ? null : `Breed: ${said}, not compared` }
  }
  const shared = [...theirs.families].filter((f) => mine.families.has(f))
  const named = [...mine.families].join(' or ')
  if (shared.length === 0) {
    // Another breed that is easily taken for the dog's adds a little: breeds are named by eye.
    const alike = lookalikeOf(theirs.families, mine.families)
    if (alike !== null) {
      return { points: WEIGHT.breedAlike, reason: `Breed: ${said}, easily taken for ${alike.mine}` }
    }
    // A mix on either side is named less surely than a pure breed, so it takes less away.
    const off = mine.mix || theirs.mix ? WEIGHT.breedOffMix : WEIGHT.breedOff
    return { points: -off, reason: `Breed: ${said}, unlike ${named}` }
  }
  const same = listing.traits.breeds.some((w) => dog.traits.breeds.includes(w))
  // Named by its family ("lab mix, close to Labrador"), or by the dog's own word when the post
  // already used the family's name.
  const close = said !== (shared[0] as string).toLowerCase()
  return {
    points: WEIGHT.breed,
    reason: same
      ? `Breed: ${said}, the same`
      : `Breed: ${said}, close to ${close ? shared[0] : dog.traits.breeds.join(', ')}`,
  }
}

function colorPart(dog: Search, listing: Listing): Part {
  const mine = readColors(dog.traits.colors)
  const theirs = readColors(listing.traits.colors)
  const said = listing.traits.colors.join(', ')
  if (mine.size === 0 || theirs.size === 0) {
    return { points: 0, reason: listing.traits.colors.length === 0 ? null : `Colour: ${said}, not compared` }
  }
  const shared = [...theirs].filter((f) => mine.has(f))
  if (shared.length === 0) {
    // Two words light can swap for one coat take nothing away, and add nothing (#110).
    const swap = lightSwapOf(listing.traits.colors, dog.traits.colors)
    if (swap !== null) {
      return {
        points: 0,
        reason: `Colour: ${said}, not counted against ${dog.traits.colors.join(', ')}, since light can make ${swap.theirs} and ${swap.mine} look alike`,
      }
    }
    return { points: -WEIGHT.colorOff, reason: `Colour: ${said}, unlike ${dog.traits.colors.join(', ')}` }
  }
  // How much of the shorter description the other one answers: "black" against "black and white"
  // is all of it, since people leave colours out, and "black and white" against "black and tan"
  // is half. One shared colour among several is common between any two dogs, so it earns its share.
  const share = shared.length / Math.min(mine.size, theirs.size)
  if (share < 1) {
    return {
      points: WEIGHT.color * share,
      reason: `Colour: ${said}, partly like ${dog.traits.colors.join(', ')}`,
    }
  }
  const same = listing.traits.colors.some((w) => dog.traits.colors.includes(w))
  return {
    points: WEIGHT.color,
    reason: same ? `Colour: ${said}, the same` : `Colour: ${said}, close to ${dog.traits.colors.join(', ')}`,
  }
}

/** Size, sex or age: the same adds, one step apart adds nothing, farther takes some away. */
function orderedPart(
  label: string,
  mine: string,
  theirs: string,
  order: Record<string, number>,
  add: number,
  off: number,
  near: boolean,
): Part {
  const a = order[mine] ?? -1
  const b = order[theirs] ?? -1
  if (a < 0 || b < 0) return { points: 0, reason: null }
  if (a === b) return { points: add, reason: `${label}: ${theirs}, the same` }
  if (near && Math.abs(a - b) === 1) return { points: 0, reason: `${label}: ${theirs}, close to ${mine}` }
  return { points: -off, reason: `${label}: ${theirs}, not ${mine}` }
}

const SEX_ORDER: Record<Sex, number> = { male: 0, female: 1, unknown: -1 }

/**
 * The telling marks both sides name (#96), one part each: a three-legged dog and a three-legged
 * stray say more than their breed does. A mark only one side names adds nothing and takes nothing
 * away, since most posts leave marks out. A listing's marks are read from its own words.
 */
function markParts(search: Search, listing: Listing): Part[] {
  const mine = readMarks(search.marks)
  if (mine.length === 0) return []
  const theirs = readMarks(listing.text)
  return mine
    .filter((m) => theirs.includes(m))
    .map((m, i) => ({ points: i < MOST_MARKS ? WEIGHT.mark : 0, reason: MARK_WORDS[m] }))
}

function setAsideOf(
  search: Search,
  listing: Listing,
  now: number,
  keepsDays: number,
  how: How,
): { why: SetAsideReason; reason: string } | null {
  if (listing.species === 'other') {
    return { why: 'not-a-dog', reason: 'Set aside: the post is about an animal that is not a dog' }
  }
  const before = Date.parse(search.lastSeenAt) - listingTime(listing)
  if (before > how.graceMs) {
    return { why: 'before-missing', reason: `Set aside: dated ${span(before)} before ${searchTime(search, how)}` }
  }
  if (listing.kind === 'lost') {
    return { why: 'lost-post', reason: 'Set aside: a post about a lost dog, not one that was found or seen' }
  }
  if (listing.goneAt !== null) {
    const gone = now - Date.parse(listing.goneAt)
    if (gone > keepsDays * DAY_MS) {
      return {
        why: 'long-gone',
        reason: `Set aside: gone from its source ${span(gone)} ago, longer than strays are usually kept`,
      }
    }
  }
  return null
}

/**
 * Scores one listing against one search (a dog, or a lost post's search) at `now` (the caller's
 * clock). Every listing gets a result: a low band never hides a listing, and a set-aside one
 * keeps its reason and is still shown.
 */
export function scoreListing(search: Search, listing: Listing, now: string, options: ScoreOptions = {}): Scored {
  const nowMs = Date.parse(now)
  const keepsDays = options.keepsStraysDays ?? KEEPS_STRAYS_DAYS
  const how: How = {
    graceMs: (options.beforeGraceDays ?? BEFORE_GRACE_DAYS) * DAY_MS,
    lostPost: options.lostPost ?? false,
  }
  const t = search.traits
  const l = listing.traits
  const breed = breedPart(search, listing)
  const color = colorPart(search, listing)
  const marks = markParts(search, listing)
  const where = [distancePart(search, listing, how), timePart(search, listing, how)]
  const looks = [
    breed,
    color,
    orderedPart('Size', t.size, l.size, SIZE_ORDER, WEIGHT.size, WEIGHT.sizeOff, true),
    orderedPart('Sex', t.sex, l.sex, SEX_ORDER, WEIGHT.sex, WEIGHT.sexOff, false),
    orderedPart('Age', t.age, l.age, AGE_ORDER, WEIGHT.age, WEIGHT.ageOff, true),
    ...marks,
  ]
  const parts: Part[] = [...where, ...looks]
  const sum = (ps: Part[]) => ps.reduce((total, p) => total + p.points, 0)
  const evidence = sum(parts)
  const score = Math.min(1, Math.max(0, (evidence - MIN) / (MAX - MIN)))
  const reasons = parts.flatMap((p) => (p.reason === null ? [] : [p.reason]))

  const unstated = [
    ['size', t.size !== 'unknown' && l.size === 'unknown'],
    ['sex', t.sex !== 'unknown' && l.sex === 'unknown'],
    ['age', t.age !== 'unknown' && l.age === 'unknown'],
  ]
    .filter(([, missing]) => missing)
    .map(([name]) => name as string)
  if (unstated.length > 0) reasons.push(capital(`${unstated.join(', ')} not given in the post, so not compared`))

  const aside = setAsideOf(search, listing, nowMs, keepsDays, how)
  if (aside !== null) return { score, band: 'weak', reasons: [aside.reason, ...reasons], setAside: aside.why }
  const look: Look = {
    points: sum(looks),
    telling: breed.points >= WEIGHT.breed || color.points >= WEIGHT.color || marks.length > 0,
    against: breed.points < 0 || (color.points < 0 && breed.points <= 0),
  }
  return { score, band: bandOf(evidence, look), reasons, setAside: null }
}

/** What the look says, apart from place and time: what `bandOf` reads besides the evidence. */
type Look = {
  /** The points breed, colour, size, sex, age and the shared marks add. */
  points: number
  /** A breed that agrees, a colour that agrees in full, or a telling mark both sides name. */
  telling: boolean
  /** An unlike breed, or an unlike colour with no breed that agrees or looks alike. */
  against: boolean
}

/**
 * The band for a listing nothing sets aside. Breed, colour and the telling marks are what tell one
 * dog from another of its size and sex, and a pound takes in many dogs of one size and sex in a
 * town in a week. So a listing is weak, whatever place and time say, unless the look carries it
 * (#77, #86, #100):
 * - a telling trait agrees: the breed, the colour in full, or a mark both sides name;
 * - no telling trait says against it: an unlike breed, whatever its colour, since black, white
 *   and brown are too common to answer it, or an unlike colour with no breed that agrees or looks
 *   alike (colour words cross families, so an agreeing breed answers one);
 * - the look adds at least `LOOK_AT`.
 * The listing still ranks where its evidence puts it and is never set aside for any of this,
 * since shelters mislabel breeds. An unknown trait never lowers a score, but it never carries a
 * band either.
 */
function bandOf(evidence: number, look: Look): Band {
  if (look.against || !look.telling || look.points < LOOK_AT) return 'weak'
  return evidence >= STRONG_AT ? 'strong' : evidence >= POSSIBLE_AT ? 'possible' : 'weak'
}

/** A dog's results in the order the page shows them: best first, set-aside ones after the rest. */
export function rankScored<T extends { score: number; setAside: SetAsideReason | null; listingId: number }>(
  items: readonly T[],
): T[] {
  return [...items].sort(
    (a, b) =>
      Number(a.setAside !== null) - Number(b.setAside !== null) || b.score - a.score || a.listingId - b.listingId,
  )
}
