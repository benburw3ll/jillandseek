import { describe, expect, it } from 'vitest'
import type { Dog } from '../dog.ts'
import type { Listing } from '../listing.ts'
import { type Age, type Sex, type Size, unknownTraits } from '../traits.ts'
import { rankScored, scoreListing } from './score.ts'
import { lookalikeOf, readBreeds, readColors } from './words.ts'

// A made-up dog and made-up listings at lat 0, lon 0. Nothing here is a real dog, post or place.

const NOW = '2026-03-01T12:00:00.000Z'
const LAST_SEEN = '2026-02-20T12:00:00.000Z'

const dog: Dog = {
  id: 1,
  label: 'Zorbulon',
  lastSeenAt: LAST_SEEN,
  lastSeenDayOnly: false,
  lastSeenTown: 'Example Town',
  lastSeenPlace: null,
  lat: 0,
  lon: 0,
  placePrecision: 'town',
  traits: { breeds: ['labrador'], colors: ['yellow'], size: 'large', sex: 'female', age: 'adult' },
  marks: null,
  notes: null,
  photos: [],
  status: 'missing',
  foundAt: null,
  createdAt: LAST_SEEN,
  updatedAt: LAST_SEEN,
}

function listing(over: Partial<Listing> = {}): Listing {
  return {
    id: 10,
    sourceId: 'example-portal',
    sourceKey: 'ex-1',
    url: 'https://listings.example/ex-1',
    kind: 'found',
    species: 'dog',
    postedAt: '2026-02-22T12:00:00.000Z',
    placeText: null,
    town: null,
    county: null,
    // About 3 km north of the dog's last-seen place.
    lat: 0.027,
    lon: 0,
    placePrecision: 'point',
    traits: { breeds: ['lab mix'], colors: ['tan'], size: 'large', sex: 'female', age: 'adult' },
    text: null,
    photoUrls: [],
    contact: null,
    firstSeenAt: '2026-02-22T13:00:00.000Z',
    lastSeenAt: '2026-02-28T13:00:00.000Z',
    goneAt: null,
    ...over,
  }
}

const withTraits = (t: Partial<Listing['traits']>) => listing({ traits: { ...listing().traits, ...t } })

describe('scoreListing', () => {
  it('ranks a close, recent listing of the same breed and colour strong, with plain reasons', () => {
    const s = scoreListing(dog, listing(), NOW)
    expect(s.setAside).toBeNull()
    expect(s.band).toBe('strong')
    // The dog is placed by her town, so the distance is from the town's middle: about right.
    expect(s.reasons).toContain('Found about 3 km from where she was last seen')
    // Between two points on the map it is measured.
    const pointed = scoreListing({ ...dog, placePrecision: 'point' }, listing(), NOW)
    expect(pointed.reasons).toContain('Found 3 km from where she was last seen')
    expect(s.reasons).toContain('Breed: lab mix, close to Labrador')
    expect(s.reasons).toContain('Colour: tan, close to yellow')
  })

  it('scores lower as the listing is farther away and later', () => {
    const near = scoreListing(dog, listing(), NOW).score
    const far = scoreListing(dog, listing({ lat: 0.9 }), NOW).score
    const late = scoreListing(dog, listing({ postedAt: '2026-04-20T12:00:00.000Z' }), NOW).score
    expect(far).toBeLessThan(near)
    expect(late).toBeLessThan(near)
  })

  it('sets aside a listing dated before the dog went missing, with its reason', () => {
    const s = scoreListing(dog, listing({ postedAt: '2026-02-10T12:00:00.000Z' }), NOW)
    expect(s.setAside).toBe('before-missing')
    expect(s.band).toBe('weak')
    expect(s.reasons[0]).toBe('Set aside: dated 10 days before she was last seen')
  })

  it('does not set aside a post dated hours before the last-seen time (dates are often day-only)', () => {
    expect(scoreListing(dog, listing({ postedAt: '2026-02-20T00:00:00.000Z' }), NOW).setAside).toBeNull()
  })

  it('sets aside a listing that is not a dog, a lost post and one long gone from its source, each with a reason', () => {
    const notDog = scoreListing(dog, listing({ species: 'other' }), NOW)
    expect(notDog.setAside).toBe('not-a-dog')
    const lost = scoreListing(dog, listing({ kind: 'lost' }), NOW)
    expect(lost.setAside).toBe('lost-post')
    const gone = scoreListing(dog, listing({ goneAt: '2026-02-21T12:00:00.000Z' }), NOW)
    expect(gone.setAside).toBe('long-gone')
    const goneLately = scoreListing(dog, listing({ goneAt: '2026-02-28T12:00:00.000Z' }), NOW)
    expect(goneLately.setAside).toBeNull()
    for (const s of [notDog, lost, gone]) expect(s.reasons[0]).toMatch(/^Set aside: /)
  })

  it.each(['size', 'sex', 'age'] as const)('never lowers a score when the %s is unknown', (trait) => {
    const values: Record<typeof trait, readonly string[]> = {
      size: ['small', 'medium', 'large'] satisfies Size[],
      sex: ['male', 'female'] satisfies Sex[],
      age: ['puppy', 'young', 'adult', 'senior'] satisfies Age[],
    }
    const unknown = scoreListing(dog, withTraits({ [trait]: 'unknown' }), NOW).score
    for (const v of values[trait]) {
      // The same as a wrong value or better, never worse.
      const known = scoreListing(dog, withTraits({ [trait]: v }), NOW).score
      if (v === dog.traits[trait]) expect(known).toBeGreaterThan(unknown)
      else expect(unknown).toBeGreaterThanOrEqual(known)
    }
    // Unknown on the dog's side too: the same as not comparing it at all.
    const dogUnknown = { ...dog, traits: { ...dog.traits, [trait]: 'unknown' } }
    for (const v of values[trait]) {
      expect(scoreListing(dogUnknown, withTraits({ [trait]: v }), NOW).score).toBe(unknown)
    }
  })

  it('never lowers a score when the breed, colour or place is unknown', () => {
    const wrongBreed = scoreListing(dog, withTraits({ breeds: ['beagle'] }), NOW).score
    const wrongColor = scoreListing(dog, withTraits({ colors: ['black'] }), NOW).score
    expect(scoreListing(dog, withTraits({ breeds: [] }), NOW).score).toBeGreaterThan(wrongBreed)
    expect(scoreListing(dog, withTraits({ breeds: ['zorbulon'] }), NOW).score).toBeGreaterThan(wrongBreed)
    expect(scoreListing(dog, withTraits({ colors: [] }), NOW).score).toBeGreaterThan(wrongColor)
    const farAway = scoreListing(dog, listing({ lat: 3 }), NOW).score
    const unplaced = scoreListing(dog, listing({ lat: null, lon: null, placePrecision: 'unknown' }), NOW).score
    expect(unplaced).toBeGreaterThanOrEqual(farAway)
    const late = scoreListing(dog, listing({ postedAt: '2026-06-20T12:00:00.000Z' }), NOW).score
    const undated = scoreListing(dog, listing({ postedAt: null, firstSeenAt: '2026-06-20T12:00:00.000Z' }), NOW)
    expect(undated.score).toBeGreaterThanOrEqual(late)
    expect(undated.reasons).toContain('The post gives no date, so time was not compared')
    const unplacedDog = { ...dog, lat: null, lon: null, placePrecision: 'unknown' as const }
    expect(scoreListing(unplacedDog, listing(), NOW).reasons[0]).toBe(
      "Where she was last seen can't be placed on a map, so distance was not compared",
    )
  })

  it('gives every match at least one reason, also one with nothing known', () => {
    const bare = listing({
      kind: 'unknown',
      species: 'unknown',
      postedAt: null,
      lat: null,
      lon: null,
      placePrecision: 'unknown',
      traits: unknownTraits(),
    })
    const unknownDog = { ...dog, lat: null, lon: null, placePrecision: 'unknown' as const, traits: unknownTraits() }
    for (const [d, l] of [
      [dog, listing()],
      [dog, bare],
      [unknownDog, bare],
      [unknownDog, listing({ kind: 'lost' })],
    ] as const) {
      const s = scoreListing(d, l, NOW)
      expect(s.reasons.length).toBeGreaterThan(0)
      for (const r of s.reasons) expect(r.length).toBeGreaterThan(0)
    }
  })

  it('never words a reason as an identification, a percent or a score', () => {
    const cases = [listing(), listing({ kind: 'lost' }), withTraits({ sex: 'male', breeds: ['beagle'] })]
    for (const l of cases) {
      for (const r of scoreListing(dog, l, NOW).reasons) {
        expect(r).not.toMatch(/%|identif|your dog|is (?:she|he|the dog)\b|score|match found/i)
      }
    }
  })

  it('is pure: the same inputs give the same result', () => {
    expect(scoreListing(dog, listing(), NOW)).toEqual(scoreListing(dog, listing(), NOW))
  })

  it('adds a little for a breed easily taken for the dog’s, between the same breed and an unlike one', () => {
    const shepherd = { ...dog, traits: { ...dog.traits, breeds: ['german shepherd'] } }
    const same = scoreListing(shepherd, withTraits({ breeds: ['german shepherd dog'] }), NOW)
    const alike = scoreListing(shepherd, withTraits({ breeds: ['belgian malinois'] }), NOW)
    const unlike = scoreListing(shepherd, withTraits({ breeds: ['beagle'] }), NOW)
    expect(alike.reasons).toContain('Breed: belgian malinois, easily taken for German Shepherd')
    expect(same.score).toBeGreaterThan(alike.score)
    expect(alike.score).toBeGreaterThan(unlike.score)
    // Easily taken for it still ranks above a post that names no breed at all.
    expect(alike.score).toBeGreaterThan(scoreListing(shepherd, withTraits({ breeds: [] }), NOW).score)
  })

  it('takes less away for an unlike breed when either side is a mix', () => {
    const pure = scoreListing(dog, withTraits({ breeds: ['beagle'] }), NOW)
    const mix = scoreListing(dog, withTraits({ breeds: ['beagle mix'] }), NOW)
    expect(mix.reasons).toContain('Breed: beagle mix, unlike Labrador')
    expect(mix.score).toBeGreaterThan(pure.score)
    expect(scoreListing(dog, withTraits({ breeds: [] }), NOW).score).toBeGreaterThan(mix.score)
  })

  it('bands weak a listing of an unlike breed that only town, time, size and sex agree with (#77)', () => {
    // A shelter's list: the same town, taken in the next day, the same size and sex, no colour.
    const stray = (t: Partial<Listing['traits']>) =>
      listing({
        kind: 'shelter-stray',
        postedAt: '2026-02-21T00:00:00.000Z',
        lat: 0,
        lon: 0,
        placePrecision: 'town',
        traits: { breeds: ['beagle'], colors: [], size: 'large', sex: 'female', age: 'unknown', ...t },
      })
    for (const l of [stray({}), stray({ breeds: ['beagle mix'] }), stray({ age: 'adult' })]) {
      const s = scoreListing(dog, l, NOW)
      expect(s.setAside).toBeNull()
      expect(s.band).toBe('weak')
    }
    const unlike = scoreListing(dog, stray({}), NOW)
    expect(unlike.reasons).toContain('Breed: beagle, unlike Labrador')
    // It still ranks on its evidence: above the same stray far away, below one of no named breed.
    expect(unlike.score).toBeGreaterThan(scoreListing(dog, { ...stray({}), lat: 1 }, NOW).score)
    const unnamed = scoreListing(dog, stray({ breeds: [] }), NOW)
    expect(unnamed.score).toBeGreaterThan(unlike.score)
    // An unknown breed and colour never weaken a band.
    expect(unnamed.band).toBe('possible')
  })

  it('keeps a mislabelled listing possible or better when its colour agrees (#77)', () => {
    const mislabelled = listing({
      kind: 'shelter-stray',
      postedAt: '2026-02-21T00:00:00.000Z',
      lat: 0,
      lon: 0,
      placePrecision: 'town',
      traits: { breeds: ['beagle'], colors: ['gold'], size: 'large', sex: 'female', age: 'unknown' },
    })
    const s = scoreListing(dog, mislabelled, NOW)
    expect(s.setAside).toBeNull()
    expect(['strong', 'possible']).toContain(s.band)
    expect(s.reasons).toContain('Colour: gold, close to yellow')
  })

  it('gives a colour that agrees only in part its share, and lets it answer no unlike breed', () => {
    const twoTone = { ...dog, traits: { ...dog.traits, colors: ['black', 'white'] } }
    const stray = (t: Partial<Listing['traits']>) =>
      listing({
        kind: 'shelter-stray',
        postedAt: '2026-02-21T00:00:00.000Z',
        lat: 0,
        lon: 0,
        placePrecision: 'town',
        traits: { breeds: ['lab'], colors: ['black', 'white'], size: 'large', sex: 'female', age: 'unknown', ...t },
      })
    const whole = scoreListing(twoTone, stray({}), NOW)
    const part = scoreListing(twoTone, stray({ colors: ['black', 'tan'] }), NOW)
    const none = scoreListing(twoTone, stray({ colors: ['tan'] }), NOW)
    expect(whole.reasons).toContain('Colour: black, white, the same')
    expect(part.reasons).toContain('Colour: black, tan, partly like black, white')
    expect(whole.score).toBeGreaterThan(part.score)
    expect(part.score).toBeGreaterThan(none.score)
    // A post that names fewer colours is answered in full by the ones it names.
    const fewer = scoreListing(twoTone, stray({ colors: ['black'] }), NOW)
    expect(fewer.reasons).toContain('Colour: black, the same')
    expect(fewer.score).toBe(whole.score)
    // An unlike breed needs the whole colour: half of it leaves the listing weak, all of it does not.
    expect(scoreListing(twoTone, stray({ breeds: ['beagle mix'], colors: ['black', 'tan'] }), NOW).band).toBe('weak')
    expect(scoreListing(twoTone, stray({ breeds: ['beagle mix'] }), NOW).band).not.toBe('weak')
  })

  it('says the same town, and no distance, when both places are known only by one town', () => {
    const inTown = listing({ lat: 0, lon: 0, placePrecision: 'town' })
    const s = scoreListing(dog, inTown, NOW)
    expect(s.reasons[0]).toBe('The same town as where she was last seen')
    // A point on the map 0 km away says more than a shared town does.
    const atPoint = scoreListing({ ...dog, placePrecision: 'point' }, listing({ lat: 0, lon: 0 }), NOW)
    expect(atPoint.reasons[0]).toBe('Found less than 1 km from where she was last seen')
    expect(atPoint.score).toBeGreaterThan(s.score)
    // A shared town still ranks above a post that can't be placed, and above a far town.
    const unplaced = scoreListing(dog, listing({ lat: null, lon: null, placePrecision: 'unknown' }), NOW)
    expect(s.score).toBeGreaterThan(unplaced.score)
    expect(s.score).toBeGreaterThan(scoreListing(dog, listing({ lat: 1, lon: 0, placePrecision: 'town' }), NOW).score)
    const lostPost = scoreListing(dog, inTown, NOW, { lostPost: true })
    expect(lostPost.reasons[0]).toBe('The same town as where the lost post says the dog went missing')
  })
})

describe('rankScored', () => {
  it('puts set-aside matches after the rest, and keeps them', () => {
    const ranked = rankScored([
      { listingId: 1, score: 0.9, setAside: 'lost-post' as const },
      { listingId: 2, score: 0.2, setAside: null },
      { listingId: 3, score: 0.5, setAside: null },
    ])
    expect(ranked.map((r) => r.listingId)).toEqual([3, 2, 1])
  })
})

describe('the word tables', () => {
  it('reads breed synonyms and mixes into families', () => {
    expect([...readBreeds(['lab mix']).families]).toEqual(['Labrador'])
    expect(readBreeds(['lab mix']).mix).toBe(true)
    expect(readBreeds(['GSD']).families.has('German Shepherd')).toBe(true)
    expect(readBreeds(['husky/shepherd']).families).toEqual(new Set(['Husky', 'German Shepherd']))
    expect(readBreeds(['zorbulon']).families.size).toBe(0)
    // A breed the tables don't hold still says what kind of dog its last word names.
    expect([...readBreeds(['zorbulon hound']).families]).toEqual(['Hound'])
  })

  it('reads the breed words shelter software writes', () => {
    expect([...readBreeds(['pit bull terrier']).families]).toEqual(['Pit Bull'])
    expect(readBreeds(['pit bull terrier']).mix).toBe(false)
    expect([...readBreeds(['german shepherd dog mix']).families]).toEqual(['German Shepherd'])
    expect([...readBreeds(['chihuahua - smooth coated']).families]).toEqual(['Chihuahua'])
    expect([...readBreeds(['jack (parson) russell terrier mix']).families]).toEqual(['Jack Russell'])
    const cross = readBreeds(['maltese and poodle - miniature'])
    expect(cross.families).toEqual(new Set(['Maltese', 'Poodle']))
    expect(cross.mix).toBe(true)
    // A longer name wins over a word inside it.
    expect([...readBreeds(['american bulldog']).families]).toEqual(['American Bulldog'])
    expect([...readBreeds(['flat-coated retriever']).families]).toEqual(['Flat-Coated Retriever'])
    expect([...readBreeds(['mixed breed']).families]).toEqual([])
    expect(readBreeds(['mixed breed']).mix).toBe(true)
  })

  it('reads the breed words owners write, and two breeds in one word as a mix', () => {
    expect([...readBreeds(['frenchie']).families]).toEqual(['French Bulldog'])
    expect([...readBreeds(['blue heeler']).families]).toEqual(['Australian Cattle Dog'])
    expect([...readBreeds(['black lab']).families]).toEqual(['Labrador'])
    expect(readBreeds(['maltipoo']).families).toEqual(new Set(['Maltese', 'Poodle']))
    const two = readBreeds(['lab pit mix'])
    expect(two.families).toEqual(new Set(['Labrador', 'Pit Bull']))
    expect(two.mix).toBe(true)
    expect(readBreeds(['collie husky']).mix).toBe(true)
    expect(readBreeds(['lab x husky']).families).toEqual(new Set(['Labrador', 'Husky']))
  })

  it('names two families easily taken for one another, and none for unlike ones', () => {
    const of = (word: string) => readBreeds([word]).families
    expect(lookalikeOf(of('cane corso'), of('mastiff'))).toEqual({ theirs: 'Cane Corso', mine: 'Mastiff' })
    expect(lookalikeOf(of('american bulldog'), of('pit mix'))).toEqual({ theirs: 'American Bulldog', mine: 'Pit Bull' })
    expect(lookalikeOf(of('beagle'), of('labrador'))).toBeNull()
    expect(lookalikeOf(of('zorbulon'), of('labrador'))).toBeNull()
  })

  it("never counts a shelter's bare terrier against a pit bull, or an English Shepherd as a German one", () => {
    const of = (word: string) => readBreeds([word]).families
    expect(lookalikeOf(of('terrier'), of('pit bull'))).toEqual({ theirs: 'Terrier', mine: 'Pit Bull' })
    const pit = { ...dog, traits: { ...dog.traits, breeds: ['pit bull'] } }
    const bare = scoreListing(pit, withTraits({ breeds: ['terrier', 'mix'] }), NOW)
    expect(bare.reasons).toContain('Breed: terrier, mix, easily taken for Pit Bull')
    expect([...of('english shepherd')]).toEqual(['English Shepherd'])
    expect(lookalikeOf(of('english shepherd'), of('border collie'))).not.toBeNull()
    expect([...of('tibetan terrier')]).toEqual(['Tibetan Terrier'])
  })

  it('reads colour words into families', () => {
    expect(readColors(['fawn']).has('yellow')).toBe(true)
    expect(readColors(['black and white'])).toEqual(new Set(['black', 'white']))
    expect(readColors(['black & tan']).has('black and tan')).toBe(true)
    expect(readColors(['teal']).size).toBe(0)
  })
})
