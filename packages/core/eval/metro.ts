import type { ListingKind } from '../src/kinds.ts'
import type { Listing } from '../src/listing.ts'
import { MARKS, type Mark } from '../src/match/marks.ts'
import { distanceKm, TOWNS, type Town } from '../src/towns.ts'
import type { Age, Sex, Size, Traits } from '../src/traits.ts'
import { drawCoat, MARK_SAYINGS, ownerColors, postColors, rng } from './generate.ts'

// The dense metro part of the synthetic set (#100): one metro area over two months, as a pound and
// the people around it post. Each lost post is searched against the other listings the way the
// pairing searches it (ADR-0008). Most lost dogs never turn up in a post, and the pound holds many
// dogs of a few breeds and colours, so most lost posts should have a few likely pairs or none.
// Everything is made up and generated at run time: no real dog, post or person, and no place finer
// than a town (the public towns table). Pure: the seed and the time are arguments.

const DAY_MS = 24 * 60 * 60 * 1000
const HOUR_MS = 60 * 60 * 1000

type Rng = ReturnType<typeof rng>

/** The breeds a metro pound holds, each with the words posts use (the first is the owner's), the sizes it comes in and a weight out of 100. */
export const POUND: readonly { words: readonly string[]; sizes: readonly Size[]; weight: number }[] = [
  {
    words: ['pit bull', 'pitbull', 'pit mix', 'american pit bull terrier', 'american staffordshire terrier'],
    sizes: ['medium', 'large'],
    weight: 22,
  },
  { words: ['labrador retriever', 'lab', 'lab mix', 'retriever mix'], sizes: ['large'], weight: 11 },
  { words: ['mixed breed'], sizes: ['small', 'medium', 'large'], weight: 9 },
  { words: ['german shepherd', 'shepherd', 'shepherd mix'], sizes: ['large'], weight: 8 },
  { words: ['chihuahua', 'chihuahua mix'], sizes: ['small'], weight: 8 },
  { words: ['siberian husky', 'husky', 'husky mix'], sizes: ['medium', 'large'], weight: 7 },
  { words: ['boxer', 'boxer mix'], sizes: ['large'], weight: 4 },
  { words: ['terrier', 'terrier mix'], sizes: ['small', 'medium'], weight: 4 },
  { words: ['rottweiler', 'rottweiler mix'], sizes: ['large'], weight: 3 },
  { words: ['australian cattle dog', 'heeler', 'cattle dog mix'], sizes: ['medium'], weight: 3 },
  { words: ['shih tzu', 'shih tzu mix'], sizes: ['small'], weight: 3 },
  { words: ['dachshund', 'dachshund mix'], sizes: ['small'], weight: 3 },
  { words: ['beagle', 'beagle mix'], sizes: ['small', 'medium'], weight: 3 },
  { words: ['golden retriever', 'golden'], sizes: ['large'], weight: 2 },
  { words: ['great pyrenees', 'pyrenees mix'], sizes: ['large'], weight: 2 },
  { words: ['border collie', 'collie mix'], sizes: ['medium'], weight: 2 },
  { words: ['poodle', 'poodle mix'], sizes: ['small', 'medium'], weight: 2 },
  { words: ['yorkie'], sizes: ['small'], weight: 2 },
  { words: ['doberman'], sizes: ['large'], weight: 1 },
  { words: ['corgi'], sizes: ['small', 'medium'], weight: 1 },
]

const SIZES: readonly Size[] = ['small', 'medium', 'large']
const AGES: readonly Age[] = ['puppy', 'young', 'adult', 'senior']
const OTHER_SEX: Record<Sex, Sex> = { male: 'female', female: 'male', unknown: 'unknown' }

export type MetroOptions = {
  seed: number
  /** The set's "now": every post is at or before it. */
  now: string
  /** How many lost posts, one per lost dog. */
  lostPosts: number
  /** How many other listings: found posts, sightings and strays, the lost dogs' own among them. */
  others: number
  /** How many days the posts span, back from now. */
  days: number
  /** The metro's middle, a town in the towns table, and how far out its towns go. */
  centre: string
  radiusKm: number
}

/** A true pair: a lost post and a listing of the same made-up dog. */
export type TruePair = { lostId: number; listingId: number }

export type MetroSet = { seed: number; lost: Listing[]; others: Listing[]; truth: TruePair[] }

/** A made-up dog of the pound. */
type Dog = {
  breed: (typeof POUND)[number]
  word: string
  coat: readonly string[]
  size: Size
  sex: Sex
  age: Age
  mark: Mark | null
}

function drawDog(r: Rng): Dog {
  let roll = r.next() * POUND.reduce((sum, b) => sum + b.weight, 0)
  let breed = POUND.at(-1) as (typeof POUND)[number]
  for (const b of POUND) {
    roll -= b.weight
    if (roll < 0) {
      breed = b
      break
    }
  }
  const ageRoll = r.next()
  return {
    breed,
    word: r.chance(0.75) ? (breed.words[0] as string) : r.pick(breed.words),
    coat: drawCoat(r),
    size: r.pick(breed.sizes),
    sex: r.chance(0.5) ? 'male' : 'female',
    age: ageRoll < 0.1 ? 'puppy' : ageRoll < 0.35 ? 'young' : ageRoll < 0.85 ? 'adult' : 'senior',
    mark: r.chance(0.12) ? r.pick(MARKS) : null,
  }
}

/** A size or an age as someone judges it by eye: now and then one step off. */
function judged<T extends string>(r: Rng, order: readonly T[], value: T, off: number): T {
  if (!r.chance(off)) return value
  const i = order.indexOf(value)
  const step = i === 0 ? 1 : i === order.length - 1 ? -1 : r.chance(0.5) ? 1 : -1
  return order[i + step] as T
}

/** How each kind of post gives a dog's traits: how often a size, a sex and an age are said. */
const GIVES: Record<
  'shelter-stray' | 'found' | 'sighting',
  { breed: number; color: number; size: number; sex: number; age: number }
> = {
  'shelter-stray': { breed: 1, color: 0.8, size: 0.95, sex: 0.9, age: 0.7 },
  found: { breed: 0.9, color: 1, size: 0.8, sex: 0.5, age: 0.25 },
  sighting: { breed: 0.5, color: 1, size: 0.6, sex: 0.05, age: 0 },
}

/**
 * A dog as a found post, a sighting or a shelter's list gives it: the breed in a post's words
 * (and now and then named wrong, the way shelters do), some of its colours, and the size, sex and
 * age a stranger judges.
 */
function postTraits(r: Rng, dog: Dog, kind: keyof typeof GIVES): Traits {
  const g = GIVES[kind]
  const misnamed = r.next()
  const breedWord =
    misnamed < 0.06 ? 'mixed breed' : misnamed < 0.1 ? r.pick(r.pick(POUND).words) : r.pick(dog.breed.words)
  return {
    breeds: r.chance(g.breed) ? [breedWord] : [],
    colors: r.chance(g.color) ? postColors(r, dog.coat) : [],
    size: r.chance(g.size) ? judged(r, SIZES, dog.size, 0.15) : 'unknown',
    sex: r.chance(g.sex) ? (r.chance(0.05) ? OTHER_SEX[dog.sex] : dog.sex) : 'unknown',
    age: r.chance(g.age) ? judged(r, AGES, dog.age, 0.25) : 'unknown',
  }
}

/** Strays are taken in over days, a found dog is posted soon, a sighting the same day or so. */
const DAYS_AFTER: Record<keyof typeof GIVES, number> = { 'shelter-stray': 10, found: 4, sighting: 3 }

function drawKind(r: Rng): keyof typeof GIVES {
  const roll = r.next()
  return roll < 0.45 ? 'shelter-stray' : roll < 0.85 ? 'found' : 'sighting'
}

/** Generates the dense metro set for a seed. The same options always give the same set. */
export function generateMetro(options: MetroOptions): MetroSet {
  const r = rng(options.seed)
  const nowMs = Date.parse(options.now)
  if (Number.isNaN(nowMs)) throw new Error('now is not a moment')
  const centre = TOWNS.find((t) => t.name === options.centre)
  if (centre === undefined) throw new Error('the centre is not in the towns table')
  const metro = TOWNS.filter((t) => distanceKm(centre, t) <= options.radiusKm)
  // A pound's metro posts crowd its middle.
  const anyTown = () => (r.chance(0.35) ? centre : r.pick(metro))
  const iso = (ms: number) => new Date(Math.min(ms, nowMs)).toISOString()

  let n = 0
  const post = (kind: ListingKind, town: Town | null, atMs: number, traits: Traits, text: string): Listing => {
    n++
    const at = iso(atMs)
    const seen = iso(atMs + r.int(0, 12) * HOUR_MS)
    return {
      id: 0,
      sourceId: 'eval-metro',
      sourceKey: `metro-${options.seed}-${n}`,
      url: `https://listings.example/metro/${options.seed}/${n}`,
      kind,
      species: 'dog',
      postedAt: at,
      placeText: town?.name ?? null,
      town: town?.name ?? null,
      county: null,
      lat: town?.lat ?? null,
      lon: town?.lon ?? null,
      placePrecision: town === null ? 'unknown' : 'town',
      traits,
      text,
      photoUrls: [],
      contact: null,
      firstSeenAt: seen,
      lastSeenAt: seen,
      goneAt: null,
    }
  }
  const words = (t: Traits) => [t.colors.join(' and '), t.breeds.join(', ') || 'dog'].filter(Boolean).join(' ')
  const marked = (text: string, mark: Mark | null, p: number) =>
    mark !== null && r.chance(p) ? `${text} ${r.pick(MARK_SAYINGS[mark])}.` : text

  const lost: Listing[] = []
  const others: (Listing & { of: number | null })[] = []
  for (let i = 0; i < options.lostPosts; i++) {
    const dog = drawDog(r)
    const home = anyTown()
    const lostMs = nowMs - DAY_MS - r.next() * (options.days - 1) * DAY_MS
    // The owner's post: every colour by its plain word, and most of what the owner knows.
    const traits: Traits = {
      breeds: r.chance(0.97) ? [dog.word] : [],
      colors: ownerColors(dog.coat),
      size: r.chance(0.93) ? dog.size : 'unknown',
      sex: r.chance(0.97) ? dog.sex : 'unknown',
      age: r.chance(0.35) ? dog.age : 'unknown',
    }
    const placed = r.chance(0.88)
    const at = lostMs + r.next() * 2 * DAY_MS
    lost.push(post('lost', placed ? home : null, at, traits, marked(`Lost: ${words(traits)}.`, dog.mark, 0.6)))
    // Half the lost dogs turn up in no post at all.
    const roll = r.next()
    const found = roll < 0.5 ? 0 : roll < 0.88 ? 1 : 2
    const near = metro.filter((t) => distanceKm(home, t) <= 12)
    for (let k = 0; k < found; k++) {
      const kind = drawKind(r)
      const there = r.chance(0.4) ? home : r.pick(near)
      const t = postTraits(r, dog, kind)
      const text = marked(`${kind === 'sighting' ? 'Seen' : 'Found'}: ${words(t)}.`, dog.mark, 0.4)
      others.push({ ...post(kind, there, lostMs + r.next() * DAYS_AFTER[kind] * DAY_MS, t, text), of: i })
    }
  }
  // The rest are other dogs of the same pound, posted across the metro over the same weeks.
  while (others.length < options.others) {
    const dog = drawDog(r)
    const kind = drawKind(r)
    const t = postTraits(r, dog, kind)
    const text = marked(`${kind === 'sighting' ? 'Seen' : 'Found'}: ${words(t)}.`, dog.mark, 0.4)
    others.push({ ...post(kind, anyTown(), nowMs - r.next() * options.days * DAY_MS, t, text), of: null })
  }

  // Number the lost posts first, then the others in a shuffled order, so an id never gives a true pair away.
  lost.forEach((l, i) => {
    l.id = i + 1
  })
  for (let k = others.length - 1; k > 0; k--) {
    const m = r.int(0, k)
    ;[others[k], others[m]] = [others[m] as (typeof others)[number], others[k] as (typeof others)[number]]
  }
  const truth: TruePair[] = []
  const listings = others.map(({ of, ...l }, i) => {
    const listing = { ...l, id: lost.length + i + 1 }
    if (of !== null) truth.push({ lostId: of + 1, listingId: listing.id })
    return listing
  })
  truth.sort((a, b) => a.lostId - b.lostId || a.listingId - b.listingId)
  return { seed: options.seed, lost, others: listings, truth }
}
