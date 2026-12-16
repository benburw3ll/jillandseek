import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { findTown, type ListingCandidateInput, MAX_LOST_POSTS_LISTED } from '@jillandseek/core'
import { afterEach, describe, expect, it } from 'vitest'
import { openStore, type Store } from './store.ts'

// Pairing (ADR-0008): every test gets its own temp data home. Every post here is made up; the
// towns are public Census names from the towns table.

const homes: string[] = []
const stores: Store[] = []
afterEach(() => {
  for (const s of stores.splice(0)) s.close()
  for (const h of homes.splice(0)) rmSync(h, { recursive: true, force: true })
})

const at = (day: number) => new Date(Date.UTC(2026, 0, day, 12)).toISOString()

function open(): Store {
  const home = mkdtempSync(join(tmpdir(), 'jill-pairs-'))
  homes.push(home)
  const store = openStore({
    home,
    retention: { keepGoneDays: 90, keepFoundDays: 30 },
    now: () => new Date(at(1)),
    log: () => {},
  })
  stores.push(store)
  store.repo.syncSources([source])
  return store
}

const source = {
  id: 'example-board',
  name: 'Example Board',
  url: 'https://board.example.com/',
  region: 'Zorbulon County',
  listingKinds: ['lost' as const, 'found' as const],
  access: 'link' as const,
}

function town(name: string) {
  const t = findTown(name)
  if (t === null) throw new Error('a town from the table')
  return { town: t.name, lat: t.lat, lon: t.lon, placePrecision: 'town' as const }
}

const lab = { breeds: ['labrador'], colors: ['yellow'], size: 'large', sex: 'female', age: 'adult' } as const

const post = (key: string, extra: Partial<ListingCandidateInput> = {}): ListingCandidateInput => ({
  sourceId: source.id,
  sourceKey: key,
  url: `https://board.example.com/posts/${key}`,
  kind: 'found',
  species: 'dog',
  postedAt: at(11),
  ...town('Afton'),
  traits: { ...lab, breeds: [...lab.breeds], colors: [...lab.colors] },
  ...extra,
})

const lostPost = (key: string, extra: Partial<ListingCandidateInput> = {}) =>
  post(key, { kind: 'lost', postedAt: at(10), ...extra })

describe('pairing lost posts', () => {
  it('pairs a lost post with a near found listing, and stores nothing for a weak or set-aside one', () => {
    const { repo } = open()
    const lost = repo.upsertListing(lostPost('L-1'), at(10)).id
    const near = repo.upsertListing(post('F-near'), at(11)).id
    repo.upsertListing(
      post('F-far', {
        ...town('Ada'),
        traits: { breeds: ['beagle'], colors: ['black'], size: 'small', sex: 'male', age: 'puppy' },
      }),
      at(11),
    )
    // Dated 9 days before the lost post: past the 7-day grace, so set aside.
    repo.upsertListing(post('F-before', { postedAt: at(1) }), at(11))
    repo.upsertListing(post('F-cat', { species: 'other' }), at(11))

    expect(repo.pairLostListings(at(12))).toEqual({ lostPosts: 1, compared: 4, kept: 1, failed: 0 })
    const list = repo.listPairs()
    expect(list.items).toHaveLength(1)
    const [item] = list.items
    expect(item?.lost).toMatchObject({ id: lost, kind: 'lost', sourceKey: 'L-1' })
    expect(item?.listing).toMatchObject({ id: near, kind: 'found', sourceKey: 'F-near' })
    expect(item?.pair).toMatchObject({ lostListingId: lost, listingId: near, computedAt: at(12) })
    expect(['strong', 'possible']).toContain(item?.pair.band)
    expect(item?.pair.reasons).toContain('The same town as where the lost post says the dog went missing')
    expect(list.counts).toEqual({ lostPosts: 1, others: 4, pairs: 1, pairedLostPosts: 1 })
    expect(list.lastRun).toEqual({ ranAt: at(12), lostPosts: 1, compared: 4, kept: 1 })
  })

  it('replaces the pairs on a second run, and drops them when the lost post goes or is no longer lost', () => {
    const { repo } = open()
    repo.upsertListing(lostPost('L-1'), at(10))
    repo.upsertListing(post('F-1'), at(11))
    repo.pairLostListings(at(12))
    repo.pairLostListings(at(13))
    expect(repo.listPairs().items.map((i) => i.pair.computedAt)).toEqual([at(13)])
    expect(repo.listPairs().counts.pairs).toBe(1)

    // A full read of the source that no longer has the lost post marks it gone.
    expect(repo.markGone(source.id, ['F-1'], at(14))).toBe(1)
    expect(repo.pairLostListings(at(14))).toMatchObject({ lostPosts: 0, kept: 0 })
    expect(repo.listPairs().counts).toEqual({ lostPosts: 0, others: 1, pairs: 0, pairedLostPosts: 0 })

    // Back at its source, with a second lost post. Then the found listing they were paired with
    // becomes a lost post itself: it is no longer the other side of any pair.
    repo.upsertListing(lostPost('L-1'), at(15))
    repo.upsertListing(lostPost('L-2'), at(15))
    expect(repo.pairLostListings(at(15)).kept).toBe(2)
    repo.upsertListing(post('F-1', { kind: 'lost' }), at(16))
    expect(repo.pairLostListings(at(16))).toMatchObject({ lostPosts: 3, kept: 0 })
    expect(repo.listPairs().items).toEqual([])
  })

  it('deletes a pair with either of its listings, so the prune needs no line of its own', () => {
    const { db, repo } = open()
    const lost = repo.upsertListing(lostPost('L-1'), at(10)).id
    repo.upsertListing(post('F-1'), at(11))
    repo.upsertListing(post('F-2'), at(11))
    repo.pairLostListings(at(12))
    expect(repo.listPairs().counts.pairs).toBe(2)

    // F-1 leaves its source and is pruned 90 days after it was last seen.
    repo.markGone(source.id, ['L-1', 'F-2'], at(13))
    expect(repo.pruneExpired(at(13 + 91)).listings).toBe(1)
    expect(repo.listPairs().items.map((i) => i.listing.sourceKey)).toEqual(['F-2'])

    db.prepare('DELETE FROM listings WHERE id = ?').run(lost)
    expect(repo.listPairs().counts.pairs).toBe(0)
  })

  it('says what is held and when it last ran, also with no lost post', () => {
    const { repo } = open()
    expect(repo.listPairs()).toEqual({
      items: [],
      counts: { lostPosts: 0, others: 0, pairs: 0, pairedLostPosts: 0 },
      lastRun: null,
      verdicts: { ruledOut: 0, maybe: 0, likely: 0 },
      page: { at: 1, of: 1 },
    })
    repo.upsertListing(post('F-1'), at(11))
    expect(repo.pairLostListings(at(12))).toEqual({ lostPosts: 0, compared: 0, kept: 0, failed: 0 })
    expect(repo.listPairs()).toEqual({
      items: [],
      counts: { lostPosts: 0, others: 1, pairs: 0, pairedLostPosts: 0 },
      lastRun: { ranAt: at(12), lostPosts: 0, compared: 0, kept: 0 },
      verdicts: { ruledOut: 0, maybe: 0, likely: 0 },
      page: { at: 1, of: 1 },
    })
  })

  it('never searches a listing of kind unknown as a lost post, and searches it against one', () => {
    const { repo } = open()
    const lost = repo.upsertListing(lostPost('L-1'), at(10)).id
    const unclear = repo.upsertListing(post('U-1', { kind: 'unknown' }), at(11)).id
    repo.upsertListing(lostPost('L-cat', { species: 'other' }), at(10))
    expect(repo.pairLostListings(at(12))).toMatchObject({ lostPosts: 1, compared: 1, kept: 1 })
    const list = repo.listPairs()
    expect(list.items.map((i) => [i.pair.lostListingId, i.pair.listingId])).toEqual([[lost, unclear]])
    expect(list.counts).toEqual({ lostPosts: 1, others: 1, pairs: 1, pairedLostPosts: 1 })
  })

  it('answers each lost post with all its pairs, by its best pair, and caps by lost post', () => {
    const { db, repo } = open()
    const found = ['F-1', 'F-2', 'F-3'].map((k) => repo.upsertListing(post(k), at(11)).id) as [number, number, number]
    const lost = (key: string) => repo.upsertListing(lostPost(key), at(10)).id
    const store = db.prepare(
      `INSERT INTO pairs (lost_listing_id, listing_id, score, band, reasons, computed_at)
       VALUES (?, ?, ?, 'possible', '["A made-up reason"]', ?)`,
    )
    // Scores are set by hand, so the order is known: A's worst pair is below every pair of the
    // lost posts after it, and still comes with A.
    const a = lost('L-A')
    store.run(a, found[0], 0.5, at(12))
    store.run(a, found[1], 0.9, at(12))
    store.run(a, found[2], 0.6, at(12))
    const b = lost('L-B')
    store.run(b, found[0], 0.95, at(12))
    const middle = Array.from({ length: MAX_LOST_POSTS_LISTED - 2 }, (_, i) => {
      const id = lost(`L-M${i}`)
      store.run(id, found[0], 0.7, at(12))
      return id
    })
    // The worst lost post is past the cap, and none of its pairs is answered.
    const last = lost('L-Z')
    store.run(last, found[0], 0.3, at(12))
    store.run(last, found[1], 0.2, at(12))

    const list = repo.listPairs()
    expect(list.items.map((i) => [i.pair.lostListingId, i.pair.listingId])).toEqual([
      [b, found[0]],
      [a, found[1]],
      [a, found[2]],
      [a, found[0]],
      ...middle.map((id) => [id, found[0]]),
    ])
    expect(new Set(list.items.map((i) => i.lost.id)).size).toBe(MAX_LOST_POSTS_LISTED)
    expect(list.items.some((i) => i.lost.id === last)).toBe(false)
    expect(list.counts).toMatchObject({ pairs: MAX_LOST_POSTS_LISTED + 4, pairedLostPosts: MAX_LOST_POSTS_LISTED + 1 })

    // The lost post past the cap is on the second page, and a lost post's own page can be asked for.
    expect(list.page).toEqual({ at: 1, of: 2 })
    const second = repo.listPairs({ page: 2 })
    expect(second.items.map((i) => [i.pair.lostListingId, i.pair.listingId])).toEqual([
      [last, found[0]],
      [last, found[1]],
    ])
    expect(second.page).toEqual({ at: 2, of: 2 })
    expect(repo.listPairs({ post: last }).page).toEqual({ at: 2, of: 2 })
    expect(repo.listPairs({ page: 7 }).page).toEqual({ at: 2, of: 2 })
  })

  it('keeps the last pairs of a lost post whose pairing fails, and pairs the others', () => {
    const { db, repo } = open()
    const first = repo.upsertListing(lostPost('L-1'), at(10)).id
    const second = repo.upsertListing(lostPost('L-2'), at(10)).id
    repo.upsertListing(post('F-1'), at(11))
    expect(repo.pairLostListings(at(12)).kept).toBe(2)

    db.exec(
      `CREATE TEMP TRIGGER fail_first BEFORE INSERT ON pairs WHEN NEW.lost_listing_id = ${first}
       BEGIN SELECT RAISE(ABORT, 'made-up failure'); END`,
    )
    expect(repo.pairLostListings(at(13))).toMatchObject({ lostPosts: 2, kept: 1, failed: 1 })
    const when = Object.fromEntries(repo.listPairs().items.map((i) => [i.pair.lostListingId, i.pair.computedAt]))
    expect(when).toEqual({ [first]: at(12), [second]: at(13) })
    expect(repo.listPairs().lastRun).toMatchObject({ ranAt: at(13), kept: 1 })
  })
})
