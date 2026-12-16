import { describe, expect, it } from 'vitest'
import { Dog } from '../src/dog.ts'
import { Listing } from '../src/listing.ts'
import { readMarks } from '../src/match/marks.ts'
import { readColors } from '../src/match/words.ts'
import { distanceKm, TOWNS } from '../src/towns.ts'
import baseline from './baseline.json' with { type: 'json' }
import { DEFAULTS, METRO } from './defaults.ts'
import { BREEDS, COAT_SPREAD, COATS, generateSet, MARK_SAYINGS } from './generate.ts'
import { measure, measurePairs, newestFirst, report } from './measure.ts'
import { generateMetro } from './metro.ts'

// The synthetic test set (#18). Every dog and listing in it is made up; places are town names
// from the public towns table.

const set = generateSet(DEFAULTS)
/** #18's one-word coats: the same set, number for number, but for its colours (#85). */
const oneWord = generateSet({ ...DEFAULTS, coats: 'one' })
const metro = generateMetro(METRO)
const DAY_MS = 24 * 60 * 60 * 1000
type Place = { lat: number | null; lon: number | null }
/** Every record in the set is placed, so a null here would make the distance NaN and fail. */
const km = (a: Place, b: Place) =>
  distanceKm(
    { lat: a.lat ?? Number.NaN, lon: a.lon ?? Number.NaN },
    { lat: b.lat ?? Number.NaN, lon: b.lon ?? Number.NaN },
  )
const dogOf = (id: number) => set.dogs.find((d) => d.id === id) as Dog
const listingOf = (id: number) => set.listings.find((l) => l.id === id) as Listing
const breedOf = (word: string) => Object.keys(BREEDS).find((b) => BREEDS[b]?.includes(word))
const coatOf = (word: string) => Object.keys(COATS).find((c) => COATS[c]?.includes(word))

describe('the generator', () => {
  it('gives the same set for the same seed, and another set for another seed', () => {
    expect(generateSet(DEFAULTS)).toEqual(set)
    expect(generateSet({ ...DEFAULTS, seed: DEFAULTS.seed + 1 }).listings).not.toEqual(set.listings)
  })

  it('makes records that fit the shared schemas, with no place finer than a town', () => {
    const towns = new Set(TOWNS.map((t) => t.name))
    for (const dog of set.dogs) {
      expect(Dog.parse(dog)).toEqual(dog)
      expect(towns.has(dog.lastSeenTown)).toBe(true)
      expect(dog.lastSeenPlace).toBeNull()
    }
    for (const l of set.listings) {
      expect(Listing.parse(l)).toEqual(l)
      expect(l.placePrecision).toBe('town')
      expect(towns.has(l.town as string)).toBe(true)
      expect(l.contact).toBeNull()
    }
  })

  it('gives each dog 0 to 3 true listings, hidden among distractors', () => {
    const counts = set.dogs.map((d) => set.truth.filter((t) => t.dogId === d.id).length)
    expect(Math.min(...counts)).toBe(0)
    expect(Math.max(...counts)).toBe(3)
    expect(set.distractors.length).toBeGreaterThan(set.truth.length * 4)
  })

  it('writes true listings with breed synonyms and mixes that name the same breed', () => {
    const synonyms = set.truth.filter((t) => t.noise.breedSynonym)
    expect(synonyms.length).toBeGreaterThan(set.truth.length / 3)
    for (const t of synonyms) {
      const [dogWord] = dogOf(t.dogId).traits.breeds
      const [postWord] = listingOf(t.listingId).traits.breeds
      expect(postWord).not.toBe(dogWord)
      expect(breedOf(postWord as string)).toBe(breedOf(dogWord as string))
    }
    expect(set.truth.some((t) => listingOf(t.listingId).traits.breeds[0]?.endsWith(' mix'))).toBe(true)
  })

  it('writes true listings with other colour words for the same coat', () => {
    const changed = oneWord.truth.filter((t) => t.noise.colorWord)
    expect(changed.length).toBeGreaterThan(oneWord.truth.length / 4)
    const one = (id: number) => oneWord.listings.find((l) => l.id === id) as Listing
    for (const t of changed) {
      const [dogWord] = (oneWord.dogs.find((d) => d.id === t.dogId) as Dog).traits.colors
      const [postWord] = one(t.listingId).traits.colors
      expect(postWord).not.toBe(dogWord)
      expect(coatOf(postWord as string)).toBe(coatOf(dogWord as string))
    }
  })

  it('gives dogs coats of one to three colours, and true posts name all, some or one of them in their own words (#85)', () => {
    const many = set.dogs.filter((d) => d.traits.colors.length > 1)
    expect(many.length).toBeGreaterThan(set.dogs.length / 4)
    expect(many.length).toBeLessThan(set.dogs.length * 0.7)
    let fewer = 0
    let otherWord = 0
    for (const t of set.truth) {
      const dog = dogOf(t.dogId).traits.colors
      const post = listingOf(t.listingId).traits.colors
      const said = readColors(post)
      // Every colour a true post names is one of the dog's, whatever the word.
      expect(said.size).toBeGreaterThan(0)
      for (const f of said) expect(readColors(dog).has(f)).toBe(true)
      if (said.size < readColors(dog).size) fewer++
      if (post.some((w) => !dog.includes(w))) otherWord++
    }
    expect(fewer).toBeGreaterThan(5)
    expect(otherWord).toBeGreaterThan(5)
    // Other posts draw from a pound's spread, where black, white and brown are the commonest.
    const counts = new Map<string, number>()
    for (const l of set.listings) for (const f of readColors(l.traits.colors)) counts.set(f, (counts.get(f) ?? 0) + 1)
    const top = [...counts]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([f]) => f)
    expect(top.sort()).toEqual(['black', 'brown', 'white'])
    expect(COAT_SPREAD.reduce((sum, c) => sum + c.weight, 0)).toBe(100)
    // The rest of the set is the same as with one-word coats, number for number.
    const shape = (s: typeof set) => s.listings.map((l) => `${l.id} ${l.town} ${l.postedAt} ${l.traits.breeds}`)
    expect(shape(oneWord)).toEqual(shape(set))
  })

  it('places true listings 0 to 40 km from the last-seen town, and some far ones farther', () => {
    const kms = set.truth.map((t) => km(dogOf(t.dogId), listingOf(t.listingId)))
    expect(Math.max(...kms)).toBeLessThanOrEqual(40)
    expect(kms.some((k) => k === 0)).toBe(true)
    expect(kms.some((k) => k > 20)).toBe(true)
    const far = set.distractors.filter((d) => d.hard === 'far-away')
    expect(far).toHaveLength(set.dogs.length)
    for (const d of far) expect(km(dogOf(d.forDogId as number), listingOf(d.listingId))).toBeGreaterThan(100)
  })

  it('dates true listings 0 to 21 days after the dog was last seen, and hard ones before it', () => {
    const days = set.truth.map(
      (t) => (Date.parse(listingOf(t.listingId).postedAt as string) - Date.parse(dogOf(t.dogId).lastSeenAt)) / DAY_MS,
    )
    expect(Math.min(...days)).toBeGreaterThanOrEqual(0)
    expect(Math.max(...days)).toBeLessThanOrEqual(21)
    expect(days.some((d) => d > 14)).toBe(true)
    for (const d of set.distractors.filter((x) => x.hard === 'before-last-seen')) {
      const dog = dogOf(d.forDogId as number)
      const post = listingOf(d.listingId)
      expect((post.postedAt as string) < dog.lastSeenAt).toBe(true)
      expect(km(dog, post)).toBeLessThanOrEqual(10)
    }
  })

  it("puts a shelter list in each dog's own town: strays taken in that week, with no colour (#77)", () => {
    const strays = set.distractors.filter((d) => d.hard === 'shelter')
    expect(strays).toHaveLength(set.dogs.length * DEFAULTS.shelterPerDog)
    for (const d of strays) {
      const dog = dogOf(d.forDogId as number)
      const stray = listingOf(d.listingId)
      expect(stray.kind).toBe('shelter-stray')
      expect(stray.town).toBe(dog.lastSeenTown)
      expect(stray.traits.colors).toEqual([])
      expect(stray.traits.size).not.toBe('unknown')
      expect(stray.traits.sex).not.toBe('unknown')
      const days = (Date.parse(stray.postedAt as string) - Date.parse(dog.lastSeenAt)) / DAY_MS
      expect(days).toBeGreaterThanOrEqual(0)
      expect(days).toBeLessThanOrEqual(10)
    }
    // Without it the set is #18's: the same dogs and true listings, and no shelter list.
    const plain = generateSet({ ...DEFAULTS, shelterPerDog: 0 })
    expect(plain.listings).toHaveLength(set.listings.length - strays.length)
    expect(plain.dogs).toEqual(set.dogs)
    const noises = (s: typeof set) => s.truth.map((t) => `${t.dogId} ${t.noise.days}`).sort()
    expect(noises(plain)).toEqual(noises(set))
  })

  it('gives some dogs a telling mark, some of their true posts and a few other posts too (#96)', () => {
    for (const [mark, sayings] of Object.entries(MARK_SAYINGS)) {
      for (const words of sayings) expect(readMarks(words)).toEqual([mark])
    }
    const marked = set.dogs.filter((d) => d.marks !== null)
    expect(marked.length).toBeGreaterThan(10)
    expect(marked.length).toBeLessThan(50)
    const shares = (marks: string | null, id: number) =>
      readMarks(marks).some((m) => readMarks(listingOf(id).text).includes(m))
    const trueShared = set.truth.filter((t) => shares(dogOf(t.dogId).marks, t.listingId))
    const trueOfMarked = set.truth.filter((t) => dogOf(t.dogId).marks !== null)
    expect(trueShared.length).toBeGreaterThan(0)
    expect(trueShared.length).toBeLessThan(trueOfMarked.length)
    expect(
      set.distractors.some((d) => d.hard === 'far-away' && shares(dogOf(d.forDogId as number).marks, d.listingId)),
    ).toBe(true)
    expect(
      set.distractors.filter((d) => d.hard === null && readMarks(listingOf(d.listingId).text).length > 0).length,
    ).toBeGreaterThan(0)
  })

  it('leaves sex and age unknown or wrong on some true listings, and writes found posts and sightings', () => {
    const sexes = new Set(set.truth.map((t) => t.noise.sex))
    const ages = new Set(set.truth.map((t) => t.noise.age))
    expect([...sexes].sort()).toEqual(['same', 'unknown', 'wrong'])
    expect([...ages].sort()).toEqual(['same', 'unknown', 'wrong'])
    const kinds = new Set(set.truth.map((t) => listingOf(t.listingId).kind))
    expect(kinds.has('found') && kinds.has('sighting')).toBe(true)
  })
})

describe('the dense metro part (#100)', () => {
  it('gives the same set for the same seed, and another for another seed', () => {
    expect(generateMetro(METRO)).toEqual(metro)
    expect(generateMetro({ ...METRO, seed: METRO.seed + 1 }).others).not.toEqual(metro.others)
  })

  it('makes lost posts and other listings that fit the shared schema, in one metro over two months', () => {
    const centre = TOWNS.find((t) => t.name === METRO.centre) as (typeof TOWNS)[number]
    const metroTowns = new Set(TOWNS.filter((t) => distanceKm(centre, t) <= METRO.radiusKm).map((t) => t.name))
    expect(metro.lost).toHaveLength(METRO.lostPosts)
    expect(metro.others.length).toBeGreaterThanOrEqual(METRO.others)
    const from = Date.parse(METRO.now) - METRO.days * DAY_MS
    for (const l of [...metro.lost, ...metro.others]) {
      expect(Listing.parse(l)).toEqual(l)
      if (l.town !== null) expect(metroTowns.has(l.town)).toBe(true)
      expect(l.placePrecision === 'town' || l.placePrecision === 'unknown').toBe(true)
      expect(Date.parse(l.postedAt as string)).toBeGreaterThanOrEqual(from)
      expect((l.postedAt as string) <= METRO.now).toBe(true)
      expect(l.contact).toBeNull()
    }
    expect(metro.lost.every((l) => l.kind === 'lost')).toBe(true)
    expect(new Set(metro.others.map((l) => l.kind))).toEqual(new Set(['shelter-stray', 'found', 'sighting']))
    expect(new Set([...metro.lost, ...metro.others].map((l) => l.id)).size).toBe(
      metro.lost.length + metro.others.length,
    )
  })

  it('finds about half the lost dogs in a later post nearby, and leaves the rest unfound', () => {
    const found = new Set(metro.truth.map((t) => t.lostId))
    expect(found.size).toBeGreaterThan(metro.lost.length * 0.35)
    expect(found.size).toBeLessThan(metro.lost.length * 0.65)
    for (const t of metro.truth) {
      const lost = metro.lost.find((l) => l.id === t.lostId) as Listing
      const other = metro.others.find((l) => l.id === t.listingId) as Listing
      const days = (Date.parse(other.postedAt as string) - Date.parse(lost.postedAt as string)) / DAY_MS
      expect(days).toBeGreaterThan(-2)
      expect(days).toBeLessThanOrEqual(10)
      if (lost.lat !== null && other.lat !== null) expect(km(lost, other)).toBeLessThanOrEqual(12)
    }
  })
})

describe('the measure', () => {
  it('scores a perfect matcher at full recall and rank 1, and a reversed one worse', () => {
    const perfect = measure(set, (dog, listings) => {
      const wanted = new Set(set.truth.filter((t) => t.dogId === dog.id).map((t) => t.listingId))
      return [...listings]
        .sort((a, b) => Number(wanted.has(b.id)) - Number(wanted.has(a.id)))
        .map((l) => ({ listingId: l.id, band: wanted.has(l.id) ? ('strong' as const) : ('weak' as const) }))
    })
    expect(perfect).toMatchObject({ recallAt5: 1, recallAt20: 1, otherStrong: 0, otherPossible: 0 })
    expect(perfect.trueBands).toEqual({ strong: set.truth.length, possible: 0, weak: 0 })
    expect(perfect.medianRank).toBeLessThanOrEqual(2)
    const reversed = measure(set, (dog, listings) => newestFirst(dog, listings).reverse())
    expect(reversed.recallAt20).toBeLessThan(1)
  })

  it('counts the other listings a matcher bands strong or possible, per dog, and gives no bands for the baseline', () => {
    const everything = measure(set, (_dog, listings) => listings.map((l) => ({ listingId: l.id, band: 'possible' })))
    expect(everything.otherStrong).toBe(0)
    expect(everything.otherPossible).toBe((set.listings.length * set.dogs.length - set.truth.length) / set.dogs.length)
    expect(measure(set, newestFirst)).toMatchObject({ otherStrong: null, otherPossible: null, trueBands: null })
  })

  it('counts the likely pairs each lost post gets on the metro part, and where its true pairs rank (#100)', () => {
    const perfect = measurePairs(metro, (lost, others) => {
      const wanted = new Set(metro.truth.filter((t) => t.lostId === lost.id).map((t) => t.listingId))
      return [...others]
        .sort((a, b) => Number(wanted.has(b.id)) - Number(wanted.has(a.id)))
        .map((l) => ({ listingId: l.id, band: wanted.has(l.id) ? ('possible' as const) : ('weak' as const) }))
    })
    expect(perfect).toMatchObject({ recallAt5: 1, recallAt20: 1, otherStrong: 0, otherPossible: 0 })
    expect(perfect.likelyPerLostPost).toBe(Math.round((metro.truth.length / metro.lost.length) * 10_000) / 10_000)
    expect(perfect.none).toBeGreaterThan(0.3)
    const everything = measurePairs(metro, (_lost, others) => others.map((l) => ({ listingId: l.id, band: 'strong' })))
    expect(everything).toMatchObject({
      likelyPerLostPost: metro.others.length,
      likelyMedian: metro.others.length,
      threeOrFewer: 0,
    })
    expect(measurePairs(metro, newestFirst)).toMatchObject({ likelyPerLostPost: null, trueBands: null })
  })

  it('keeps baseline.json equal to the figures for the default set', () => {
    expect(baseline).toEqual(report(set, metro, DEFAULTS.now))
  })
})
