import { describe, expect, it } from 'vitest'
import type { Listing } from '../listing.ts'
import { townCover } from './townCover.ts'

// A made-up dog and made-up listings around lat 0, lon 0. Nothing here is a real dog, post or place.

const dog = { lastSeenTown: 'Example Town', lat: 0, lon: 0 }

function listing(over: Partial<Listing> = {}): Listing {
  return {
    id: 10,
    sourceId: 'example-portal',
    sourceKey: 'ex-1',
    url: 'https://listings.example/ex-1',
    kind: 'shelter-stray',
    species: 'dog',
    postedAt: '2026-02-22T12:00:00.000Z',
    placeText: null,
    town: 'Quuxville',
    county: null,
    // About 40 km north of the dog's town.
    lat: 0.36,
    lon: 0,
    placePrecision: 'town',
    traits: { breeds: [], colors: [], size: 'unknown', sex: 'unknown', age: 'unknown' },
    text: null,
    photoUrls: [],
    contact: null,
    firstSeenAt: '2026-02-22T13:00:00.000Z',
    lastSeenAt: '2026-02-28T13:00:00.000Z',
    goneAt: null,
    ...over,
  }
}

describe('townCover', () => {
  it('finds no listing from the dog’s town, and says how far the nearest one is', () => {
    const cover = townCover(dog, [listing(), listing({ id: 11, town: 'Zorbulon Falls', lat: 0.9 })])
    expect(cover).toMatchObject({ inTown: 0, elsewhere: 2, noTown: 0 })
    expect(Math.round(cover.nearestKm ?? 0)).toBe(40)
  })

  it('counts a listing still at its source from the dog’s town, however the town is written', () => {
    const cover = townCover({ ...dog, lastSeenTown: 'Saint Quux' }, [
      listing({ town: 'St. Quux' }),
      listing({ id: 11 }),
    ])
    expect(cover).toMatchObject({ inTown: 1, elsewhere: 1 })
  })

  it('leaves out listings gone from their source, lost posts and other animals', () => {
    const cover = townCover(dog, [
      listing({ town: 'Example Town', goneAt: '2026-02-27T12:00:00.000Z' }),
      listing({ id: 11, town: 'Example Town', kind: 'lost' }),
      listing({ id: 12, town: 'Example Town', species: 'other' }),
    ])
    expect(cover).toEqual({ inTown: 0, elsewhere: 0, noTown: 0, nearestKm: null })
  })

  it('counts listings that give no town apart, never as from another town or as the nearest', () => {
    const cover = townCover(dog, [
      listing({ town: null, lat: 0.01 }),
      listing({ id: 11, town: null, lat: null, lon: null }),
      listing({ id: 12 }),
    ])
    expect(cover).toMatchObject({ inTown: 0, elsewhere: 1, noTown: 2 })
    expect(Math.round(cover.nearestKm ?? 0)).toBe(40)
  })

  it('gives no distance when nothing, or the dog, can be placed on a map', () => {
    expect(townCover(dog, [listing({ lat: null, lon: null })]).nearestKm).toBeNull()
    expect(townCover({ ...dog, lat: null, lon: null }, [listing()]).nearestKm).toBeNull()
  })
})
