import { describe, expect, it } from 'vitest'
import { DogForm } from './dog.ts'
import { ListingCandidate, placeOf } from './listing.ts'
import { scoreListing } from './match/score.ts'
import { distanceKm, findTown } from './towns.ts'
import { findZip } from './zips.ts'

// Public codes and town names from the Census tables, with made-up streets and dogs.

const NOW = '2026-01-20T12:00:00.000Z'

const candidate = (sourceKey: string, placeText: string | null, town: string | null = 'Minneapolis') =>
  ListingCandidate.parse({
    sourceId: 'zorbulon-pound',
    sourceKey,
    url: `https://pound.example.com/strays/${sourceKey}`,
    kind: 'found',
    species: 'dog',
    postedAt: '2026-01-12T18:00:00.000Z',
    placeText,
    town,
    traits: { breeds: ['beagle'], colors: ['brown', 'white'], size: 'medium', sex: 'male', age: 'adult' },
  })

describe('findZip', () => {
  it('reads the code a place ends in or names after its state', () => {
    for (const place of ['55412', 'Zorb and Quux, Minneapolis, MN 55412', 'Quux Ave (55412)', 'Quux, MN 55412-1234']) {
      expect(findZip(place)?.zip).toBe('55412')
    }
    expect(findZip('Minneapolis Mn 55412 near the made-up lake')?.zip).toBe('55412')
  })

  it('reads no house number, no code it does not hold, and none when two are named', () => {
    expect(findZip('55012 Zorbulon Road 8, Litchfield')).toBeNull()
    expect(findZip('Beverly Hills, CA 90210')).toBeNull()
    expect(findZip('55412 or 55117')).toBeNull()
    expect(findZip('Zorb Street')).toBeNull()
    expect(findZip(null)).toBeNull()
  })

  it('reads no case, kennel, tag or lot number as a code', () => {
    for (const place of [
      'case #55409, Minneapolis',
      'Kennel 55410.',
      'tag 55409 / call',
      'Lot 55410 (back)',
      'ID: 55409',
    ]) {
      expect(findZip(place)).toBeNull()
    }
    // A code beside one of them is still read.
    expect(findZip('Kennel 7, Minneapolis, MN 55409')?.zip).toBe('55409')
  })
})

describe('a place with a postal code (ADR-0013)', () => {
  it("is put at a city's code, and stays at the town for a large code or one far from the town", () => {
    const city = candidate('Z-1', 'Quux Ave N, Minneapolis MN 55412')
    expect(city.placePrecision).toBe('zip')
    expect(city.lat).toBe(findZip('55412')?.lat)

    const rural = findTown('Marshall')
    expect(candidate('Z-2', 'Marshall MN 56258', 'Marshall')).toMatchObject({
      lat: rural?.lat,
      lon: rural?.lon,
      placePrecision: 'town',
    })
    const town = findTown('Duluth')
    expect(candidate('Z-3', 'MN 55412', 'Duluth')).toMatchObject({ lat: town?.lat, placePrecision: 'town' })
  })

  it('places a post whose town no table holds, a large code as roughly as a town', () => {
    expect(placeOf('Quuxville', 'MN 55412')?.placePrecision).toBe('zip')
    expect(placeOf(null, 'MN 56258')?.placePrecision).toBe('town')
    expect(placeOf('Quuxville', null)).toBeNull()
  })

  it('places a missing dog at the code in its street or landmark', () => {
    const form = { lastSeenAt: '2026-01-10T18:00:00.000Z', lastSeenTown: 'Minneapolis' }
    expect(DogForm.parse({ ...form, lastSeenPlace: 'Quux Park, 55412' }).placePrecision).toBe('zip')
    expect(DogForm.parse(form).placePrecision).toBe('town')
  })

  it('ranks the nearer of two listings in one city first, and says when the code is the same', () => {
    const dog = {
      ...DogForm.parse({
        lastSeenAt: '2026-01-10T18:00:00.000Z',
        lastSeenTown: 'Minneapolis',
        lastSeenPlace: '55412',
        traits: { breeds: ['beagle'], colors: ['brown', 'white'], size: 'medium', sex: 'male', age: 'adult' },
      }),
    }
    const listing = (c: ReturnType<typeof candidate>) => ({
      ...c,
      id: 1,
      firstSeenAt: NOW,
      lastSeenAt: NOW,
      goneAt: null,
    })
    const near = scoreListing(dog, listing(candidate('Z-1', 'MN 55412')), NOW)
    const far = scoreListing(dog, listing(candidate('Z-2', 'MN 55417')), NOW)
    expect(distanceKm(findZip('55412') as never, findZip('55417') as never)).toBeGreaterThan(10)
    expect(near.score).toBeGreaterThan(far.score)
    expect(near.reasons.join(' ')).toContain('The same postal code as')
    expect(far.reasons.join(' ')).toMatch(/about 1\d km from/)

    // The whole city apart costs more between two codes than the same distance does between towns.
    const townDog = { ...dog, ...placeOf('Minneapolis', null) } as typeof dog
    const away = findTown('Minnetonka')
    const townGap =
      scoreListing(townDog, listing(candidate('Z-3', null)), NOW).score -
      scoreListing(townDog, listing(candidate('Z-4', null, 'Minnetonka')), NOW).score
    expect(distanceKm(away as never, findTown('Minneapolis') as never)).toBeGreaterThan(10)
    expect(near.score - far.score).toBeGreaterThan(townGap)
  })
})
