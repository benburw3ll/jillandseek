import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { findTown, type ListingCandidateInput, SAVED_POSTS_SOURCE, type SavedPostInput } from '@jillandseek/core'
import { registryEntries } from '@jillandseek/sources'
import { afterEach, describe, expect, it } from 'vitest'
import { openStore, type Store } from './store.ts'
import { verdictsOf } from './verdicts.ts'

// Verdicts (ADR-0012): every test gets its own temp data home. Every post, note and photo link
// here is made up; the town is a public Census name from the towns table.

const homes: string[] = []
const stores: Store[] = []
afterEach(() => {
  for (const s of stores.splice(0)) s.close()
  for (const h of homes.splice(0)) rmSync(h, { recursive: true, force: true })
})

const at = (day: number) => new Date(Date.UTC(2026, 0, day, 12)).toISOString()

const source = {
  id: 'example-board',
  name: 'Example Board',
  url: 'https://board.example.com/',
  region: 'Zorbulon County',
  listingKinds: ['lost' as const, 'found' as const],
  access: 'link' as const,
}

function open(): Store {
  const home = mkdtempSync(join(tmpdir(), 'jill-verdicts-'))
  homes.push(home)
  const store = openStore({
    home,
    retention: { keepGoneDays: 90, keepFoundDays: 30 },
    now: () => new Date(at(1)),
    log: () => {},
  })
  stores.push(store)
  store.repo.syncSources([...registryEntries.filter((e) => e.id === SAVED_POSTS_SOURCE), source])
  return store
}

const afton = findTown('Afton')
if (afton === null) throw new Error('a town from the table')

const link = (key: string) => `https://board.example.com/posts/${key}`

const post = (key: string, extra: Partial<ListingCandidateInput> = {}): ListingCandidateInput => ({
  sourceId: source.id,
  sourceKey: key,
  url: link(key),
  kind: 'found',
  species: 'dog',
  postedAt: at(11),
  town: afton.name,
  lat: afton.lat,
  lon: afton.lon,
  placePrecision: 'town',
  traits: { breeds: ['labrador'], colors: ['yellow'], size: 'large', sex: 'female', age: 'adult' },
  ...extra,
})

const lostPost = (key: string, extra: Partial<ListingCandidateInput> = {}) =>
  post(key, { kind: 'lost', postedAt: at(10), ...extra })

describe('verdicts', () => {
  it('keeps a ruled-out pair out after the next run, for both listings of a dog held twice', () => {
    const { repo } = open()
    const lost = repo.upsertListing(lostPost('L-1'), at(10)).id
    // The same lost post, saved by a look before a list read it: one dog, held twice (#101).
    const twin = repo.upsertListing(
      lostPost('L-1', { sourceId: SAVED_POSTS_SOURCE, sourceKey: link('L-1') }),
      at(10),
    ).id
    const found = repo.upsertListing(post('F-1'), at(11)).id
    repo.pairLostListings(at(12))
    // A pair is stored for each listing of the dog, and one shows: the counts say what shows.
    expect(repo.listPairs().items).toHaveLength(1)
    expect(repo.listPairs().counts).toMatchObject({ pairs: 1, pairedLostPosts: 1 })

    const given = repo.giveVerdict(twin, found, { verdict: 'not-it', note: 'A white toe on one' }, at(13))
    expect(given).toEqual({ ok: true, verdict: { verdict: 'not-it', note: 'A white toe on one', decidedAt: at(13) } })
    repo.pairLostListings(at(14))
    const list = repo.listPairs()
    expect(list.items).toEqual([])
    expect(list.counts).toMatchObject({ pairs: 0, pairedLostPosts: 0 })
    expect(list.verdicts).toEqual({ ruledOut: 1, maybe: 0, likely: 0 })
    // Asked for, it shows with its note, under the listing of the dog that shows.
    const shown = repo.listPairs({ ruledOut: true }).items
    expect(shown.map((i) => [i.lost.id, i.verdict?.note])).toEqual([[lost, 'A white toe on one']])

    // Taken back through the other listing, the pair shows again as not compared.
    expect(repo.takeBackVerdict(lost, found)).toBe(true)
    expect(repo.listPairs().items.map((i) => i.verdict)).toEqual([null])
    expect(repo.takeBackVerdict(lost, found)).toBe(false)
  })

  it('lists likely, then maybe, then the pairs nobody compared, best first within each', () => {
    const { db, repo } = open()
    const found = ['F-1', 'F-2', 'F-3'].map((k) => repo.upsertListing(post(k), at(11)).id) as [number, number, number]
    const a = repo.upsertListing(lostPost('L-A'), at(10)).id
    const b = repo.upsertListing(lostPost('L-B'), at(10)).id
    const store = db.prepare(
      `INSERT INTO pairs (lost_listing_id, listing_id, score, band, reasons, computed_at)
       VALUES (?, ?, ?, 'possible', '["A made-up reason"]', ?)`,
    )
    store.run(a, found[0], 0.9, at(12))
    store.run(a, found[1], 0.8, at(12))
    store.run(a, found[2], 0.7, at(12))
    store.run(b, found[0], 0.6, at(12))
    repo.giveVerdict(a, found[2], { verdict: 'maybe' }, at(13))
    repo.giveVerdict(b, found[0], { verdict: 'likely', note: 'The same notch in one ear' }, at(13))
    // A new verdict on a pair replaces the old one.
    repo.giveVerdict(a, found[1], { verdict: 'maybe' }, at(13))
    repo.giveVerdict(a, found[1], { verdict: 'not-it' }, at(14))

    const list = repo.listPairs({ ruledOut: true })
    expect(list.items.map((i) => [i.lost.id, i.listing.id, i.verdict?.verdict ?? null])).toEqual([
      [b, found[0], 'likely'],
      [a, found[2], 'maybe'],
      [a, found[0], null],
      [a, found[1], 'not-it'],
    ])
    // The score, band and reasons are the matcher's still.
    expect(list.items.map((i) => i.pair.score)).toEqual([0.6, 0.7, 0.9, 0.8])
    expect(list.verdicts).toEqual({ ruledOut: 1, maybe: 1, likely: 1 })
  })

  it('goes with either listing, and a changed photo shows the pair again as not compared', () => {
    const { db, repo } = open()
    const photo = (name: string) => [`https://board.example.com/photos/${name}.jpg`]
    const lost = repo.upsertListing(lostPost('L-1', { photoUrls: photo('L-1') }), at(10)).id
    const found = repo.upsertListing(post('F-1', { photoUrls: photo('F-1') }), at(11)).id
    const other = repo.upsertListing(post('F-2'), at(11)).id
    repo.pairLostListings(at(12))
    repo.giveVerdict(lost, found, { verdict: 'not-it', note: 'Its eyes are blue' }, at(13))
    repo.giveVerdict(lost, other, { verdict: 'maybe' }, at(13))
    expect(repo.listPairs().items.map((i) => i.listing.id)).toEqual([other])

    // The found listing's photo changes at its source: what was seen no longer holds.
    repo.upsertListing(post('F-1', { photoUrls: photo('F-1-new') }), at(14))
    expect(repo.listPairs().items.map((i) => [i.listing.id, i.verdict?.verdict ?? null])).toEqual([
      [other, 'maybe'],
      [found, null],
    ])

    const held = () => (db.prepare('SELECT COUNT(*) AS n FROM pair_verdicts').get() as { n: number }).n
    expect(held()).toBe(2)
    db.prepare('DELETE FROM listings WHERE id = ?').run(other)
    expect(held()).toBe(1)
    db.prepare('DELETE FROM listings WHERE id = ?').run(lost)
    expect(held()).toBe(0)
  })

  it('gives none to what is not a pair: a listing not held, two found dogs, or one dog held twice', () => {
    const { repo } = open()
    const lost = repo.upsertListing(lostPost('L-1'), at(10)).id
    const twin = repo.upsertListing(
      lostPost('L-1', { sourceId: SAVED_POSTS_SOURCE, sourceKey: link('L-1'), kind: 'found' }),
      at(10),
    ).id
    const found = repo.upsertListing(post('F-1'), at(11)).id
    const giving = (l: number, o: number) => repo.giveVerdict(l, o, { verdict: 'likely' }, at(12))
    expect(giving(lost, 9999)).toEqual({ ok: false, code: 'not-found' })
    expect(giving(twin, found)).toEqual({ ok: false, code: 'not-a-pair' })
    expect(giving(found, lost)).toEqual({ ok: false, code: 'not-a-pair' })
    expect(giving(lost, twin)).toEqual({ ok: false, code: 'same-dog' })
    expect(repo.listPairs().verdicts).toEqual({ ruledOut: 0, maybe: 0, likely: 0 })
  })

  /** A look's saved post of a yellow Labrador in Afton, lost or found on 2026-01-10. */
  const saved = (link: string, extra: Partial<SavedPostInput> = {}): SavedPostInput => ({
    site: 'Example board',
    link,
    kind: 'found',
    town: afton.name,
    breed: 'Labrador',
    color: 'yellow',
    sex: 'female',
    size: 'large',
    age: 'adult',
    date: '2026-01-10',
    ...extra,
  })

  it('hands a deleted saved twin’s verdict to the listing of its dog that stays', () => {
    const { repo } = open()
    const [lost = -1, found = -1] = repo
      .savePosts([saved(link('L-1'), { kind: 'lost' }), saved(link('F-1'), { date: '2026-01-11' })], at(12))
      .map((r) => r.id ?? -1)
    // The same dog posted again on another board, saved as a twin of the first.
    const twin =
      repo.savePosts([saved('https://other.example.org/posts/9', { kind: 'lost', sameAs: link('L-1') })], at(12))[0]
        ?.id ?? -1
    repo.pairLostListings(at(12))
    expect(repo.giveVerdict(twin, found, { verdict: 'not-it', note: '' }, at(13)).ok).toBe(true)

    expect(repo.deletePost(twin)).toBe(true)
    repo.pairLostListings(at(14))
    // The dog stays ruled out: its pair stays off the list until asked for.
    expect(repo.listPairs().items).toEqual([])
    expect(repo.listPairs().verdicts).toEqual({ ruledOut: 1, maybe: 0, likely: 0 })
    const shown = repo.listPairs({ ruledOut: true }).items
    expect(shown.map((p) => [p.lost.id, p.listing.id, p.verdict?.verdict])).toEqual([[lost, found, 'not-it']])
  })

  it('names a post by the key it carries, one that went into a pound’s listing too, and refuses a key two dogs carry', () => {
    const { db, repo } = open()
    const pound = 'https://pound.example.com/found/K-7'
    repo.recordRead(source.id, [post('K-7', { url: pound })], false, at(11))
    // The look's post with key 7 is the pound's listing at its link: the key went into it.
    repo.savePosts([saved(link('L-1'), { kind: 'lost' }), saved(pound, { key: '7' })], at(12))
    const held = repo.listListings().items
    const lost = held.find((l) => l.url === link('L-1'))?.id ?? -1
    const swept = held.find((l) => l.url === pound)?.id ?? -1
    expect(repo.saveVerdicts([{ lost: link('L-1'), other: '7', verdict: 'maybe' }], at(13))).toEqual([
      { outcome: 'saved', code: null, fields: [] },
    ])
    expect(verdictsOf(db)(lost, swept)).toMatchObject({ verdict: 'maybe' })

    // A post on a group's page carries key 7 too: the key now names two dogs, and none is guessed.
    repo.savePosts([saved('https://group.example.net/page', { key: '7', breed: 'Beagle' })], at(14))
    expect(repo.saveVerdicts([{ lost: link('L-1'), other: '7', verdict: 'not-it' }], at(15))).toEqual([
      { outcome: 'refused', code: 'ambiguous', fields: ['other'] },
    ])
  })
})
