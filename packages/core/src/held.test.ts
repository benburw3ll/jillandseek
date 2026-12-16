import { describe, expect, it } from 'vitest'
import { byUrgency, type HeldBy, type HeldDog, heldOf, keeperInWords, mayHaveLeft, shortestHoldLine } from './held.ts'
import type { Listing } from './listing.ts'
import type { Verdict } from './verdict.ts'

// Made-up posts: invented words, no real post or dog.

const NOW = '2026-01-20T18:00:00.000Z'

const listing = (over: Partial<Listing> = {}): Listing => ({
  id: 1,
  sourceId: 'quux-pound',
  sourceKey: 'Z1',
  url: 'https://pound.example.org/Z1',
  kind: 'shelter-stray',
  species: 'dog',
  postedAt: '2026-01-12T12:00:00.000Z',
  firstSeenAt: '2026-01-12T13:00:00.000Z',
  lastSeenAt: NOW,
  goneAt: null,
  reunitedAt: null,
  adoptable: null,
  placeText: null,
  town: null,
  county: null,
  lat: null,
  lon: null,
  placePrecision: 'unknown',
  traits: { breeds: [], colors: [], size: 'unknown', sex: 'unknown', age: 'unknown' },
  text: null,
  photoUrls: [],
  contact: null,
  ...over,
})

describe('who has a found dog, from its words (#105)', () => {
  it('reads a pound, a shelter, the police or a vet that has the dog now', () => {
    expect(keeperInWords('Found a black dog on Quux Ave. No collar, taken to animal control.')).toBe('pound')
    expect(keeperInWords('Brought her to the Quuxville Humane Society this morning.')).toBe('shelter')
    expect(keeperInWords('The sheriff’s office picked him up last night')).toBe('police')
    expect(keeperInWords('Hit by a car, he is now at the Quux Animal Hospital.')).toBe('vet')
    // Taken to a vet by a deputy, the vet holds it; taken there by the finder, nobody says who has it.
    expect(keeperInWords('Held by: a deputy took it to the Quux Valley Vet')).toBe('vet')
    expect(keeperInWords('Animal control picked her up this morning.')).toBe('pound')
    expect(keeperInWords("Finder: 'At Quuxville Animal Services'. Friendly.")).toBe('pound')
    // The line a saved post keeps its holder in, with or without a word of where or how.
    expect(keeperInWords('Tan dog.\nHeld by: Quuxville Animal Services\nPosted: 2026-12-10')).toBe('pound')
    expect(keeperInWords('Held by: Quux Police Department (post says contact them)')).toBe('police')
    expect(keeperInWords('I have him at my house.\nHeld by: Quuxville Animal Services')).toBe('pound')
    // The last clause that says so wins: the vet first, the shelter after.
    expect(keeperInWords('Took him to the vet. He is now at the shelter.')).toBe('shelter')
  })

  it('leaves unknown as unknown: no keeper, the finder has it, or only what may happen', () => {
    expect(keeperInWords(null)).toBeNull()
    expect(keeperInWords('At the shelter they said nobody had called.')).toBeNull()
    expect(keeperInWords('Held by: the finder, working with a humane society on a chip scan')).toBeNull()
    expect(keeperInWords("Held by: Held at the finder's home, reported to Quux Animal Control")).toBeNull()
    expect(keeperInWords('Held by: a rescue')).toBeNull()
    expect(keeperInWords('Held by: not the shelter, a neighbour')).toBeNull()
    expect(keeperInWords('Held by: unknown, animal control was called')).toBeNull()
    expect(keeperInWords('Held by: neighbour; police scanned him')).toBeNull()
    expect(keeperInWords('Found a tan dog near the park. Call 555-0142.')).toBeNull()
    expect(keeperInWords('Took her to the vet to scan for a chip, no chip. She is safe with us.')).toBeNull()
    expect(keeperInWords('Will take him to the shelter if nobody claims him by Monday.')).toBeNull()
    expect(keeperInWords("I don't want to take him to the pound.")).toBeNull()
    expect(keeperInWords('Animal control was called and we have him at our house.')).toBeNull()
    expect(keeperInWords('Reported to animal control.')).toBeNull()
    // A vet that only saw the dog keeps nothing.
    expect(keeperInWords('Took him to the vet, he is fine.')).toBeNull()
  })
})

describe('a held dog', () => {
  it('is a shelter stray at its source, held since its intake day on Minnesota’s calendar', () => {
    // 01:00 UTC on the 13th is still the 12th in Minnesota.
    const stray = listing({ postedAt: '2026-01-13T01:00:00.000Z' })
    expect(heldOf(stray, NOW)).toEqual({ heldBy: 'its-source', daysHeld: 8 })
    expect(heldOf(listing({ postedAt: null }), NOW)).toEqual({ heldBy: 'its-source', daysHeld: null })
  })

  it('is a found post only when its words say who has it', () => {
    const found = listing({
      kind: 'found',
      sourceId: 'saved-posts',
      text: 'Found him on Quux St, turned in to the pound.',
    })
    expect(heldOf(found, NOW)).toEqual({ heldBy: 'pound', daysHeld: 8 })
    expect(heldOf({ ...found, text: 'Found him on Quux St, he is with us.' }, NOW)).toBeNull()
  })

  it('is no dog that left its source, a reunited post, another animal, a lost post or an unknown kind', () => {
    expect(heldOf(listing({ goneAt: '2026-01-19T12:00:00.000Z' }), NOW)).toBeNull()
    expect(heldOf(listing({ reunitedAt: '2026-01-19T12:00:00.000Z' }), NOW)).toBeNull()
    expect(heldOf(listing({ species: 'other' }), NOW)).toBeNull()
    expect(heldOf(listing({ kind: 'lost', text: 'Taken to the pound?' }), NOW)).toBeNull()
    expect(heldOf(listing({ kind: 'unknown', adoptable: { since: NOW, pending: true } }), NOW)).toBeNull()
  })

  it('comes in order: a pair seen, an adopter waiting, the holds that end soonest, then a post that may have left', () => {
    type Row = Parameters<typeof byUrgency>[0]
    const row = (
      id: number,
      daysHeld: number | null,
      {
        heldBy = 'its-source',
        adoptable = null,
        seen,
      }: { heldBy?: HeldBy; adoptable?: Listing['adoptable']; seen?: Verdict } = {},
    ): Row => ({
      held: { listing: listing({ id, adoptable }), heldBy, daysHeld },
      pairs: [{ verdict: null }, ...(seen ? [{ verdict: { verdict: seen, note: '', decidedAt: NOW } }] : [])],
    })
    const rows = [
      row(1, 88, { heldBy: 'pound' }), // a found post that may have left
      row(2, 12, { heldBy: 'vet' }), // and a newer one
      row(3, 37), // on its pound's list a long time
      row(4, 30, { adoptable: { since: NOW, pending: false } }), // on the adoptable list too
      row(5, 3), // a recent hold
      row(6, 9, { heldBy: 'pound' }), // a recent found post said to be at a pound
      row(7, 1, { adoptable: { since: NOW, pending: true } }), // an adopter waiting
      row(8, 40, { seen: 'maybe' }),
      row(9, 2, { heldBy: 'police', seen: 'likely' }),
      row(10, null), // on its pound's list since a day not given
    ]
    expect([...rows].sort(byUrgency).map((r) => r.held.listing.id)).toEqual([9, 8, 7, 6, 5, 4, 3, 10, 2, 1])
    expect(mayHaveLeft(rows[0]?.held as HeldDog)).toBe(true)
    expect(mayHaveLeft(rows[2]?.held as HeldDog)).toBe(false)
  })

  it("says the law's shortest hold once a pound has held a dog five days, and never a deadline", () => {
    const line = "The law's shortest hold is five business days."
    expect(shortestHoldLine({ heldBy: 'its-source', daysHeld: 4 })).toBeNull()
    expect(shortestHoldLine({ heldBy: 'its-source', daysHeld: 5 })).toBe(line)
    expect(shortestHoldLine({ heldBy: 'pound', daysHeld: 9 })).toBe(line)
    expect(shortestHoldLine({ heldBy: 'its-source', daysHeld: null })).toBeNull()
    // The law's hold is a pound's: a vet or the police holding a dog says nothing of it.
    expect(shortestHoldLine({ heldBy: 'vet', daysHeld: 9 })).toBeNull()
    // Nor for a found post that may have left.
    expect(shortestHoldLine({ heldBy: 'pound', daysHeld: 11 })).toBeNull()
  })
})
