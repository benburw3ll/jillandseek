import { describe, expect, it } from 'vitest'
import type { Listing } from '../listing.ts'
import { findTown } from '../towns.ts'
import { keepsPair, PAIR_BEFORE_GRACE_DAYS, scorePair, searchOfLostPost } from './pair.ts'

// A made-up lost post and made-up listings, placed at towns from the towns table. Nothing here
// is a real dog, post, person or place given in a post.

const NOW = '2026-03-01T12:00:00.000Z'
const LOST_AT = '2026-02-20T12:00:00.000Z'
const afton = findTown('Afton') ?? { lat: 0, lon: 0 }
const ada = findTown('Ada') ?? { lat: 1, lon: 1 }

function post(over: Partial<Listing> = {}): Listing {
  return {
    id: 10,
    sourceId: 'example-board',
    sourceKey: 'ex-10',
    url: 'https://board.example/ex-10',
    kind: 'found',
    species: 'dog',
    postedAt: '2026-02-22T12:00:00.000Z',
    placeText: null,
    town: 'Afton',
    county: null,
    lat: afton.lat,
    lon: afton.lon,
    placePrecision: 'town',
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

const lost = post({
  id: 1,
  sourceKey: 'ex-1',
  url: 'https://board.example/ex-1',
  kind: 'lost',
  postedAt: LOST_AT,
  firstSeenAt: '2026-02-20T13:00:00.000Z',
  traits: { breeds: ['labrador'], colors: ['yellow'], size: 'large', sex: 'female', age: 'adult' },
})

const daysBefore = (days: number) => new Date(Date.parse(LOST_AT) - days * 24 * 60 * 60 * 1000).toISOString()

describe('scorePair', () => {
  it('keeps a near, recent found listing of the same breed, with reasons that name the lost post', () => {
    const s = scorePair(lost, post(), NOW)
    expect(['strong', 'possible']).toContain(s.band)
    expect(s.setAside).toBeNull()
    expect(keepsPair(s)).toBe(true)
    expect(s.reasons).toContain('Posted 2 days after the lost post')
    expect(s.reasons).toContain('The same town as where the lost post says the dog went missing')
    expect(s.reasons).toContain('Breed: lab mix, close to Labrador')
  })

  it('does not set aside a listing dated a few days before the lost post, and says it is before', () => {
    const s = scorePair(lost, post({ postedAt: daysBefore(3) }), NOW)
    expect(s.setAside).toBeNull()
    expect(s.reasons).toContain('Posted 3 days before the lost post')
    // Inside the grace it keeps the time's full points: no lower than one posted the same day.
    expect(s.score).toBe(scorePair(lost, post({ postedAt: LOST_AT }), NOW).score)
    expect(scorePair(lost, post({ postedAt: LOST_AT }), NOW).reasons).toContain('Posted within a day of the lost post')
  })

  it('sets aside a listing dated weeks before the lost post, and does not keep it', () => {
    const s = scorePair(lost, post({ postedAt: daysBefore(21) }), NOW)
    expect(s.setAside).toBe('before-missing')
    expect(s.reasons[0]).toBe('Set aside: dated 3 weeks before the lost post')
    expect(keepsPair(s)).toBe(false)
    expect(scorePair(lost, post({ postedAt: daysBefore(PAIR_BEFORE_GRACE_DAYS + 1) }), NOW).setAside).toBe(
      'before-missing',
    )
  })

  it('does not keep a weak pair', () => {
    const far = post({
      town: 'Ada',
      lat: ada.lat,
      lon: ada.lon,
      traits: { breeds: ['beagle'], colors: ['black'], size: 'small', sex: 'male', age: 'puppy' },
    })
    const s = scorePair(lost, far, NOW)
    expect(s.band).toBe('weak')
    expect(s.setAside).toBeNull()
    expect(keepsPair(s)).toBe(false)
  })

  it('does not keep a stray of an unlike breed that only town, week, size and sex agree with (#77)', () => {
    const stray = post({
      kind: 'shelter-stray',
      traits: { breeds: ['beagle mix'], colors: [], size: 'large', sex: 'female', age: 'adult' },
    })
    const s = scorePair(lost, stray, NOW)
    expect(s.band).toBe('weak')
    expect(keepsPair(s)).toBe(false)
    // Nor with a colour that agrees (#100): in a pound one colour is shared by many breeds.
    expect(keepsPair(scorePair(lost, { ...stray, traits: { ...stray.traits, colors: ['tan'] } }, NOW))).toBe(false)
    // The same stray named by the lost dog's breed is kept.
    expect(keepsPair(scorePair(lost, { ...stray, traits: { ...stray.traits, breeds: ['lab mix'] } }, NOW))).toBe(true)
  })

  it('uses when the lost post was first read when it gives no date', () => {
    const undated = { ...lost, postedAt: null }
    expect(searchOfLostPost(undated).lastSeenAt).toBe(lost.firstSeenAt)
    expect(searchOfLostPost(lost).lastSeenAt).toBe(LOST_AT)
    expect(searchOfLostPost(lost)).toMatchObject({ lat: afton.lat, lon: afton.lon, traits: lost.traits })
    const s = scorePair(undated, post({ postedAt: daysBefore(10) }), NOW)
    expect(s.setAside).toBe('before-missing')
    expect(s.reasons[0]).toBe('Set aside: dated 10 days before the lost post')
  })

  it('never says "last seen" or words a reason as an identification', () => {
    const unplacedLost = { ...lost, town: null, lat: null, lon: null, placePrecision: 'unknown' as const }
    const cases: [Listing, Listing][] = [
      [lost, post()],
      [lost, post({ postedAt: daysBefore(3) })],
      [lost, post({ postedAt: daysBefore(21) })],
      [lost, post({ postedAt: null })],
      [lost, post({ kind: 'sighting', lat: null, lon: null, town: null, placePrecision: 'unknown' })],
      [lost, post({ traits: { ...post().traits, sex: 'male', breeds: ['beagle'] } })],
      [unplacedLost, post({ kind: 'shelter-stray' })],
    ]
    for (const [l, other] of cases) {
      const reasons = scorePair(l, other, NOW).reasons
      expect(reasons.length).toBeGreaterThan(0)
      for (const r of reasons) {
        expect(r).not.toMatch(/last seen|\bshe\b|\bhe\b/i)
        expect(r).not.toMatch(/%|identif|your dog|is (?:she|he|the dog)\b|score|match found|same dog/i)
      }
    }
    expect(scorePair(unplacedLost, post(), NOW).reasons[0]).toBe(
      'The lost post gives no place that can be placed on a map, so distance was not compared',
    )
  })

  it.each(['size', 'sex', 'age'] as const)('never lowers a score when the %s is unknown', (trait) => {
    const values = { size: ['small', 'medium', 'large'], sex: ['male', 'female'], age: ['puppy', 'adult', 'senior'] }
    const unknown = scorePair(lost, post({ traits: { ...post().traits, [trait]: 'unknown' } }), NOW).score
    for (const v of values[trait]) {
      const known = scorePair(lost, post({ traits: { ...post().traits, [trait]: v } }), NOW).score
      if (v === lost.traits[trait]) expect(known).toBeGreaterThan(unknown)
      else expect(unknown).toBeGreaterThanOrEqual(known)
    }
    // Unknown on the lost post's side: the same as not comparing it at all.
    const lostUnknown = { ...lost, traits: { ...lost.traits, [trait]: 'unknown' } }
    for (const v of values[trait]) {
      expect(scorePair(lostUnknown, post({ traits: { ...post().traits, [trait]: v } }), NOW).score).toBe(unknown)
    }
  })
})
