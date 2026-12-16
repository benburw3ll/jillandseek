import { describe, expect, it } from 'vitest'
import type { Dog } from '../dog.ts'
import type { Listing } from '../listing.ts'
import { readMarks } from './marks.ts'
import { scorePair } from './pair.ts'
import { scoreListing } from './score.ts'

// Made-up words, a made-up dog and made-up listings at lat 0, lon 0. Nothing here is real.

describe('readMarks', () => {
  it('reads each telling mark in the ways posts write it', () => {
    expect(readMarks('Three-legged, missing her back left leg')).toEqual(['missing-leg'])
    expect(readMarks('He is a tripod, front leg amputated.')).toEqual(['missing-leg'])
    expect(readMarks('Docked tail. One blue eye and one brown eye.')).toEqual(['odd-eyes', 'short-tail'])
    expect(readMarks('Has a bobtail')).toEqual(['short-tail'])
    expect(readMarks('born without a tail')).toEqual(['short-tail'])
    expect(readMarks('Blue and brown eyes')).toEqual(['odd-eyes'])
    expect(readMarks("right eye is blue, left one isn't")).toEqual(['odd-eyes'])
    expect(readMarks('Missing an eye')).toEqual(['missing-eye'])
    expect(readMarks('one-eyed senior')).toEqual(['missing-eye'])
    expect(readMarks('Notch in his left ear')).toEqual(['torn-ear'])
    expect(readMarks('ear is torn at the tip')).toEqual(['torn-ear'])
  })

  it('gives no mark for words that deny one, for blue eyes on both sides, or for socks', () => {
    expect(readMarks('No docked tail, not missing an eye, does not have a torn ear')).toEqual([])
    expect(readMarks('Two blue eyes')).toEqual([])
    expect(readMarks('Beautiful blue eyes, both of them')).toEqual([])
    expect(readMarks('He has one eye that is blue and one brown')).toEqual(['odd-eyes'])
    expect(readMarks('White socks on three legs')).toEqual([])
    expect(readMarks('Docked ears, long tail')).toEqual([])
    expect(readMarks('Makes no eye contact, no tail wagging')).toEqual([])
    expect(readMarks('Last seen where the boats are docked at the launch')).toEqual([])
    expect(readMarks('Lost near the lake, answers to Zorbulon, call 555-0123')).toEqual([])
    expect(readMarks(null)).toEqual([])
  })
})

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
  traits: { breeds: ['beagle'], colors: ['black and tan'], size: 'medium', sex: 'male', age: 'unknown' },
  marks: 'Missing his back left leg since a puppy',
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
    postedAt: '2026-02-23T12:00:00.000Z',
    placeText: null,
    town: null,
    county: null,
    lat: 0.09,
    lon: 0,
    placePrecision: 'point',
    traits: { breeds: ['hound mix'], colors: [], size: 'medium', sex: 'unknown', age: 'unknown' },
    text: 'Found a three legged hound mix by the quux.',
    photoUrls: [],
    contact: null,
    firstSeenAt: '2026-02-23T13:00:00.000Z',
    lastSeenAt: '2026-02-28T13:00:00.000Z',
    goneAt: null,
    ...over,
  }
}

describe('a telling mark in the ranking', () => {
  it('ranks a listing that shares the dog’s mark higher than without it, and says why', () => {
    const shared = scoreListing(dog, listing(), NOW)
    const without = scoreListing(dog, listing({ text: 'Found a hound mix by the quux.' }), NOW)
    expect(shared.score).toBeGreaterThan(without.score)
    expect(shared.reasons).toContain('Both are missing a leg')
    expect(without.reasons.join(' ')).not.toContain('missing a leg')
    // Here the mark lifts the band: the same listing is possible without it, strong with it.
    expect([without.band, shared.band]).toEqual(['possible', 'strong'])
  })

  it('leaves the score unchanged when only one side names a mark', () => {
    const neither = scoreListing({ ...dog, marks: null }, listing({ text: null }), NOW)
    expect(scoreListing(dog, listing({ text: null }), NOW).score).toBe(neither.score)
    expect(scoreListing({ ...dog, marks: null }, listing(), NOW).score).toBe(neither.score)
    expect(scoreListing(dog, listing({ text: 'Has a docked tail.' }), NOW).score).toBe(neither.score)
  })

  it('never lifts a listing whose breed and colour say against it (#77)', () => {
    const unlike = listing({ traits: { ...listing().traits, breeds: ['poodle'], colors: ['white'] } })
    const s = scoreListing(dog, unlike, NOW)
    expect(s.reasons).toContain('Both are missing a leg')
    expect(s.band).toBe('weak')
  })

  it('reads a lost post’s marks from its own words when it is searched', () => {
    const lost = listing({ id: 11, kind: 'lost', postedAt: LAST_SEEN, text: 'LOST: tripod beagle, black and tan' })
    expect(scorePair(lost, listing(), NOW).reasons).toContain('Both are missing a leg')
  })
})
