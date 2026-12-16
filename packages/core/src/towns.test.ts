import { describe, expect, it } from 'vitest'
import { DogForm, DogFormPatch, detectPhotoType, PhotoName, photoTypeOf } from './dog.ts'
import { BORDER_TOWNS, distanceKm, findTown, TOWNS } from './towns.ts'

// The towns table holds public Census place names; every dog here is made up.

describe('the towns table', () => {
  it('holds Minnesota towns with coordinates inside the state', () => {
    expect(TOWNS.length).toBeGreaterThan(500)
    for (const t of TOWNS) {
      expect(t.lat).toBeGreaterThan(43.4)
      expect(t.lat).toBeLessThan(49.4)
      expect(t.lon).toBeGreaterThan(-97.3)
      expect(t.lon).toBeLessThan(-89.4)
    }
  })

  it('finds a town however its name is typed, and nothing for a made-up one', () => {
    expect(findTown('ada')?.name).toBe('Ada')
    expect(findTown('  Saint Paul ')?.name).toBe('St. Paul')
    expect(findTown('St Paul')?.name).toBe('St. Paul')
    expect(findTown('Quuxville')).toBeNull()
  })

  it('places a town over the border with its state, near its Minnesota neighbour (#103)', () => {
    const moorhead = findTown('Moorhead')
    for (const typed of ['Fargo, ND', 'fargo nd', 'Fargo, North Dakota', 'Fargo ND 58102', 'Fargo']) {
      const fargo = findTown(typed)
      expect(fargo).toMatchObject({ name: 'Fargo, ND', state: 'ND' })
      expect(distanceKm(fargo ?? { lat: 0, lon: 0 }, moorhead ?? { lat: 90, lon: 0 })).toBeLessThan(10)
    }
    expect(findTown('Superior WI')).toMatchObject({ name: 'Superior, WI', state: 'WI' })
    expect(findTown('Hudson, Wisconsin')).toMatchObject({ name: 'Hudson, WI', state: 'WI' })
    expect(findTown('St. Paul, MN 55117')).toMatchObject({ name: 'St. Paul', state: 'MN' })
    // Two states over the border have a Superior: the name alone names neither.
    expect(findTown('Superior')).toBeNull()
    expect(BORDER_TOWNS.length).toBeGreaterThan(300)
  })

  it("takes a name both sides have as Minnesota's, unless the state over the border is named", () => {
    expect(findTown('Clear Lake')).toMatchObject({ name: 'Clear Lake', state: 'MN' })
    expect(findTown('Clear Lake, MN')).toMatchObject({ name: 'Clear Lake', state: 'MN' })
    expect(findTown('Clear Lake, IA')).toMatchObject({ name: 'Clear Lake, IA', state: 'IA' })
  })

  it('places nowhere a town of a state the tables do not hold, never at a Minnesota namesake', () => {
    expect(findTown('Rochester')?.state).toBe('MN')
    expect(findTown('Rochester, NY')).toBeNull()
    expect(findTown('Albert Lea, Texas')).toBeNull()
    expect(findTown('Fargo, SD')).toBeNull()
    expect(findTown('Quuxville, ND')).toBeNull()
  })

  it('measures distance in kilometres', () => {
    expect(distanceKm({ lat: 0, lon: 0 }, { lat: 0, lon: 0 })).toBe(0)
    expect(distanceKm({ lat: 0, lon: 0 }, { lat: 1, lon: 0 })).toBeCloseTo(111.2, 0)
  })
})

describe('DogForm', () => {
  const at = '2026-01-10T12:00:00.000Z'

  it('places a last-seen town at its coordinates from the local table, at town precision', () => {
    const town = findTown('Afton')
    const dog = DogForm.parse({ label: 'Zorbulon', lastSeenAt: at, lastSeenTown: 'afton' })
    expect(dog).toMatchObject({ lastSeenTown: 'Afton', lat: town?.lat, lon: town?.lon, placePrecision: 'town' })
  })

  it('refuses a town the table does not hold, and a lat or lon of its own', () => {
    expect(DogForm.safeParse({ lastSeenAt: at, lastSeenTown: 'Quuxville' }).success).toBe(false)
    expect(DogForm.safeParse({ lastSeenAt: at, lastSeenTown: 'Ada', lat: 0, lon: 0 }).success).toBe(false)
  })

  it('moves the place only when a patch names a new town', () => {
    expect(DogFormPatch.parse({ notes: 'made-up note' })).toEqual({ notes: 'made-up note' })
    expect(DogFormPatch.parse({ lastSeenTown: 'Ada', status: 'found' })).toMatchObject({
      lastSeenTown: 'Ada',
      placePrecision: 'town',
      status: 'found',
    })
  })
})

const ascii = (text: string) => Uint8Array.from(text, (ch) => ch.charCodeAt(0))

describe('photos', () => {
  it('knows an image by its first bytes, never by a name', () => {
    expect(detectPhotoType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg')
    expect(detectPhotoType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe('image/png')
    expect(detectPhotoType(ascii('RIFF\0\0\0\0WEBPVP8 '))).toBe('image/webp')
    expect(detectPhotoType(ascii('<svg onload="x">'))).toBeNull()
    expect(detectPhotoType(new Uint8Array([]))).toBeNull()
  })

  it('takes only the one file-name shape the server writes', () => {
    const name = `${'0a'.repeat(16)}.png`
    expect(PhotoName.safeParse(name).success).toBe(true)
    expect(photoTypeOf(name)).toBe('image/png')
    for (const bad of ['notes.txt', '../x.jpg', `${'0a'.repeat(16)}.svg`, `${'0A'.repeat(16)}.jpg`, `a/${name}`]) {
      expect(PhotoName.safeParse(bad).success).toBe(false)
    }
  })
})
