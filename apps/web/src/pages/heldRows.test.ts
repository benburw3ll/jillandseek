import type { HeldRow } from '@jillandseek/core'
import { describe, expect, it } from 'vitest'
import { listing } from '../test/render.tsx'
import { heldLine, heldLines, heldRows } from './heldRows.ts'

// Made-up held dogs and lost posts: invented ids, example addresses, no real post or dog.

const RAN = '2026-01-10T12:30:00.000Z'

const lostPost = (id: number, url = `https://board.example.org/lost/L-${id}`) =>
  listing(id, { sourceId: 'quux-board', kind: 'lost', url })

/** A held dog's row in the answer: the dog, and a pair for each lost post, best first. */
const row = (dogId: number, lostIds: number[], extra: Record<string, unknown> = {}, lostUrl?: string) => {
  const dog = listing(dogId, extra)
  return {
    held: { listing: dog, heldBy: 'its-source', daysHeld: 4 },
    pairs: lostIds.map((id, i) => ({
      pair: {
        lostListingId: id,
        listingId: dogId,
        score: 0.9 - i / 100,
        band: 'possible',
        reasons: ['A reason'],
        computedAt: RAN,
      },
      lost: lostPost(id, lostUrl),
      listing: dog,
    })),
  } as unknown as HeldRow
}

describe('the sheet by dog held now (#105)', () => {
  it('has a row for each held dog with its lost posts, in the answer’s order, six shown and the count of the rest', () => {
    const rows = heldRows([
      row(1, [11, 12], { adoptable: { since: RAN, pending: true } }),
      row(2, [21, 22, 23, 24, 25, 26, 27, 28]),
      row(3, [31], { adoptable: { since: RAN, pending: false } }),
    ])
    expect(rows.map((r) => [r.held.listing.id, r.urgency, r.candidates.map((c) => c.lost.id), r.more])).toEqual([
      [1, 'adopter', [11, 12], 0],
      [2, null, [21, 22, 23, 24, 25, 26], 2],
      [3, 'adoptable', [31], 0],
    ])
    // The held dog is each candidate's other side, and a row asked to show all shows all.
    expect(rows[0]?.candidates.every((c) => c.listing.id === 1)).toBe(true)
    expect(heldRows([row(2, [21, 22, 23, 24, 25, 26, 27, 28])], false, new Set([2]))[0]?.more).toBe(0)
  })

  it('keeps only the lost posts on another site when asked, and drops a row left with none', () => {
    const sameSite = 'https://shelter.example.com/lost/L-9'
    const rows = heldRows([row(1, [11]), row(2, [21], {}, sameSite)], true)
    expect(rows.map((r) => r.held.listing.id)).toEqual([1])
    expect(rows[0]?.candidates[0]?.elsewhere).toBe(true)
    expect(heldRows([])).toEqual([])
  })

  it('says how long a dog has been held and by whom, never how long it has left', () => {
    const held = (heldBy: string, daysHeld: number | null) =>
      ({ listing: listing(1), heldBy, daysHeld }) as unknown as HeldRow['held']
    expect(heldLine(held('its-source', 12), 'Quuxville Pound')).toBe('Held 12 days at Quuxville Pound')
    expect(heldLine(held('its-source', 1), 'Quuxville Pound')).toBe('Held 1 day at Quuxville Pound')
    expect(heldLine(held('its-source', 0), 'Quuxville Pound')).toBe('Taken in today at Quuxville Pound')
    expect(heldLine(held('its-source', null), 'Quuxville Pound')).toBe('Held at Quuxville Pound, since a day not given')
    expect(heldLine(held('police', 3), 'board.example.org')).toBe(
      'With the police, its post on board.example.org says: found 3 days ago',
    )
    // A found post older than ten days says when it was posted instead: the dog may have left.
    expect(heldLine(held('police', 30), 'board.example.org')).toBe(
      'Its post on board.example.org says the police have it. Posted 30 days ago, so it may have left',
    )
  })

  it("adds the law's shortest hold from five days, then an adopter when one is or may be waiting", () => {
    const held = { listing: listing(1), heldBy: 'its-source', daysHeld: 5 } as unknown as HeldRow['held']
    expect(heldLines({ held, urgency: 'adoptable' }, 'Quuxville Pound')).toEqual([
      'Held 5 days at Quuxville Pound',
      "The law's shortest hold is five business days.",
      'An adopter may be waiting.',
    ])
    expect(heldLines({ held: { ...held, daysHeld: 4 }, urgency: null }, 'Quuxville Pound')).toEqual([
      'Held 4 days at Quuxville Pound',
    ])
  })
})
