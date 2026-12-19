import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  findTown,
  type HeldPairList,
  type ListingCandidateInput,
  type PairList,
  type PostRead,
  SAVED_POSTS_SOURCE,
  type SavedPostBody,
  type SavePostsResult,
} from '@jillandseek/core'
import { type Collector, registryEntries, type SharedFetcher } from '@jillandseek/sources'
import { afterEach, describe, expect, it } from 'vitest'
import { createFakeAiClient } from '../ai/fake.ts'
import { createApp } from '../app.ts'
import { openStore } from '../db/store.ts'
import { DEFAULT_PORT } from '../settings.ts'
import { runSweep } from '../sweep/sweep.ts'

// Saved posts (ADR-0009). Every post, dog and link here is made up: the links are on example
// domains, and the towns are public names from the towns table.

const T0 = '2026-12-16T18:00:00.000Z'
const OWN = `127.0.0.1:${DEFAULT_PORT}`
const cleanups: (() => void)[] = []
afterEach(() => {
  for (const c of cleanups.splice(0).reverse()) c()
})

/** The real registry's saved-posts entry, and a made-up automatic shelter list beside it. */
const STRAYS = {
  id: 'zorbulon-strays',
  name: 'Zorbulon Pound',
  url: 'https://strays.example.com/list',
  region: 'Minneapolis',
  listingKinds: ['shelter-stray' as const],
  access: 'automatic' as const,
  collector: 'zorbulon-strays',
  checkedOn: '2026-12-11',
  checkNote: 'Made up for a test.',
}

function setup() {
  const home = mkdtempSync(join(tmpdir(), 'jill-posts-'))
  let clock = Date.parse(T0)
  const store = openStore({
    home,
    retention: { keepGoneDays: 90, keepFoundDays: 30 },
    now: () => new Date(clock),
    log: () => {},
  })
  cleanups.push(
    () => rmSync(home, { recursive: true, force: true }),
    () => store.close(),
  )
  store.repo.syncSources([...registryEntries.filter((e) => e.id === SAVED_POSTS_SOURCE), STRAYS])
  const lines: string[] = []
  const app = createApp({
    repo: store.repo,
    now: () => new Date(clock),
    version: '0.1.0',
    schemaVersion: store.schemaVersion,
    dataHomeWritable: () => true,
    ai: createFakeAiClient({ fail: 'ai_off', status: { enabled: false } }),
    ports: [DEFAULT_PORT],
    log: (l) => lines.push(l),
  })
  const send = (method: string, path: string, body?: unknown) =>
    app.request(`http://${OWN}${path}`, {
      method,
      headers: { host: OWN, 'content-type': 'application/json', 'x-jill-and-seek': '1' },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    })
  const save = async (posts: SavedPostBody[]) => {
    const res = await send('POST', '/api/posts', { posts })
    expect(res.status).toBe(200)
    return (await res.json()) as SavePostsResult
  }
  const pairs = async (query = '') => (await (await send('GET', `/api/pairs${query}`)).json()) as PairList
  return { store, lines, send, save, pairs, advance: (ms: number) => (clock += ms) }
}

/** A stray on the made-up shelter list, in Minneapolis. */
function stray(key: string, over: Partial<ListingCandidateInput> = {}): ListingCandidateInput {
  const town = findTown('Minneapolis') ?? { name: 'Minneapolis', lat: 45, lon: -93 }
  return {
    sourceId: STRAYS.id,
    sourceKey: key,
    url: `https://strays.example.com/animal/${key}`,
    kind: 'shelter-stray',
    species: 'dog',
    postedAt: '2026-12-14T12:00:00.000Z',
    town: town.name,
    lat: town.lat,
    lon: town.lon,
    placePrecision: 'town',
    traits: { breeds: ['labrador retriever mix'], colors: ['black'], size: 'large', sex: 'male', age: 'adult' },
    ...over,
  }
}

/** One line of a look's file: a lost dog on a made-up board. */
const lostLine: SavedPostBody = {
  key: 'zb-101',
  site: 'Zorbulon Board',
  link: 'https://board.example.org/lost/101?utm_source=share',
  kind: 'lost',
  status: 'open',
  date: '2026-12-13',
  town: 'Minneapolis, MN',
  zip: '55401',
  place: 'near the river',
  name: 'Quux',
  breed: 'Lab mix',
  color: 'black, red collar',
  sex: 'male',
  size: 'large',
  age: '5 years',
  marks: 'white patch on the chest',
  photo: 'A black dog with a white chest and floppy ears.',
  extra: 'Ran off during a walk.',
  photoUrl: 'https://img.example.org/101.jpg',
}

describe('saved posts', () => {
  it('pairs a saved lost post with a stray at once, and keeps its link, photo address and words', async () => {
    const s = setup()
    const strayId = s.store.repo.upsertListing(stray('S-1'), T0).id
    const body = await s.save([lostLine])
    expect(body.counts).toEqual({ saved: 1, updated: 0, merged: 0, unchanged: 0, refused: 0 })
    expect(body.searched).toBe(true)
    const [result] = body.results
    expect(result).toMatchObject({ outcome: 'saved', code: null, pairs: 1 })

    const list = await s.pairs()
    expect(list.items).toHaveLength(1)
    const item = list.items[0]
    expect(item?.listing.id).toBe(strayId)
    expect(item?.pair.band).not.toBe('weak')
    expect(item?.lost).toMatchObject({
      id: result?.id,
      sourceId: SAVED_POSTS_SOURCE,
      url: lostLine.link,
      kind: 'lost',
      species: 'dog',
      postedAt: '2026-12-13T12:00:00.000Z',
      town: 'Minneapolis',
      placeText: 'near the river 55401',
      photoUrls: ['https://img.example.org/101.jpg'],
      contact: null,
      traits: { breeds: ['lab mix'], colors: ['black'], size: 'large', sex: 'male', age: 'adult' },
    })
    // The words, readable, with the marks and what the photo shows under their own labels.
    expect(item?.lost.text).toContain('Marks: white patch on the chest')
    expect(item?.lost.text).toContain('Photo: A black dog with a white chest')
    // The two links are on different sites.
    expect((await s.pairs('?crossSite=true')).items).toHaveLength(1)
  })

  it('matches a saved found post against a missing dog', async () => {
    const s = setup()
    const town = findTown('Afton') ?? { name: 'Afton', lat: 44.9, lon: -92.8 }
    const dog = s.store.repo.createDog(
      {
        label: 'Zorbulon',
        lastSeenAt: '2026-12-12T18:00:00.000Z',
        lastSeenDayOnly: false,
        lastSeenTown: town.name,
        lastSeenPlace: null,
        lat: town.lat,
        lon: town.lon,
        placePrecision: 'town',
        traits: { breeds: ['beagle'], colors: ['tan'], size: 'small', sex: 'female', age: 'adult' },
        marks: null,
        notes: null,
      },
      T0,
    )
    const body = await s.save([
      {
        link: 'https://board.example.org/found/7',
        extra: 'Found a small tan beagle near Afton on 12/14. Spayed female.',
      },
    ])
    const [result] = body.results
    expect(result?.outcome).toBe('saved')
    expect(result?.matches).toEqual([{ dogId: dog.id, band: 'strong', setAside: false }])
    const matched = s.store.repo.listMatchedListings(dog.id).items.find((i) => i.listing.id === result?.id)
    expect(matched?.listing).toMatchObject({ kind: 'found', town: 'Afton', postedAt: '2026-12-14T12:00:00.000Z' })
  })

  it('saving the same file twice changes nothing but the last-look time', async () => {
    const s = setup()
    s.store.repo.upsertListing(stray('S-1'), T0)
    const file = [lostLine, { link: 'https://board.example.org/found/8', extra: 'Found a black lab in Blaine.' }]
    const first = await s.save(file)
    expect(first.results.map((r) => r.outcome)).toEqual(['saved', 'saved'])
    const ids = first.results.map((r) => r.id ?? 0)
    const before = ids.map((id) => s.store.repo.getListing(id))
    const pairsBefore = await s.pairs()

    s.advance(60 * 60 * 1000)
    const again = await s.save(file)
    expect(again.counts).toEqual({ saved: 0, updated: 0, merged: 0, unchanged: 2, refused: 0 })
    expect(again.searched).toBe(false)
    expect(ids.map((id) => s.store.repo.getListing(id))).toEqual(
      before.map((l) => ({ ...l, lastSeenAt: '2026-12-16T19:00:00.000Z' })),
    )
    expect(s.store.repo.counts().listings).toBe(3)
    // No search ran: the pairs and the last run are as they were.
    const pairsAfter = await s.pairs()
    expect(pairsAfter.items.map((i) => i.pair)).toEqual(pairsBefore.items.map((i) => i.pair))
    expect(pairsAfter.lastRun).toEqual(pairsBefore.lastRun)

    // The link is the post's identity: without its tracking part it is still the same post.
    const plain = await s.save([{ ...lostLine, link: 'https://board.example.org/lost/101' }])
    expect(plain.results[0]).toMatchObject({ outcome: 'updated', id: ids[0] })
    expect(s.store.repo.counts().listings).toBe(3)
  })

  it('refuses a bad post with a code and saves the rest of the batch', async () => {
    const s = setup()
    const body = await s.save([
      { link: 'not a link', kind: 'lost' },
      { link: 'https://board.example.org/lost/9', date: '12/14' },
      { link: `https://board.example.org/${'x'.repeat(250)}` },
      { link: 'https://board.example.org/lost/10', extra: 'Lost dog in Blaine.' },
    ] as SavedPostBody[])
    expect(body.results.map((r) => [r.outcome, r.code, r.fields])).toEqual([
      ['refused', 'invalid', ['link']],
      ['refused', 'invalid', ['date']],
      ['refused', 'link-too-long', ['link']],
      ['saved', null, []],
    ])
    // Each refused field says the shape it should take, never what it held.
    expect(body.results[1]?.wanted).toEqual({ date: 'a day as YYYY-MM-DD, empty for none, or null' })
    expect(body.results[0]?.wanted.link).toMatch(/^a web address that starts with https:\/\//)
    expect((await s.send('POST', '/api/posts', { posts: [] })).status).toBe(400)
  })

  it('a sweep leaves a saved post alone; reunited or deleted, it takes its pairs and matches with it', async () => {
    const s = setup()
    s.store.repo.upsertListing(stray('S-1'), T0)
    const saved = await s.save([lostLine, { link: 'https://board.example.org/found/8', extra: 'Found a dog.' }])
    const [lostId = 0, foundId = 0] = saved.results.map((r) => r.id ?? 0)

    // A full read of the shelter list that no longer holds S-1 marks only its own listings gone.
    const fetcher: SharedFetcher = {
      forSource: (url) => ({ get: async () => ({ url, status: 200, contentType: 'text/plain', body: '' }) }),
    }
    const collector: Collector = {
      id: STRAYS.collector,
      sourceId: STRAYS.id,
      minIntervalMinutes: 30,
      fetchPages: async (f) => [await f.get(STRAYS.url)],
      parse: () => [stray('S-2')],
    }
    await runSweep({ repo: s.store.repo, collectors: [collector], fetcher, now: () => new Date(T0), log: () => {} })
    expect(s.store.repo.getListing(lostId)?.goneAt).toBeNull()
    expect(s.store.repo.getListing(foundId)?.goneAt).toBeNull()
    expect((await s.pairs()).counts.pairs).toBeGreaterThan(0)

    const reunited = await s.send('POST', `/api/posts/${lostId}/reunited`, {})
    expect(reunited.status).toBe(200)
    expect(((await reunited.json()) as { reunitedAt: string }).reunitedAt).toBe(T0)
    expect((await s.pairs()).counts).toMatchObject({ lostPosts: 0, pairs: 0 })
    // Saved again by a later look, it stays reunited and off the searches.
    await s.save([{ ...lostLine, extra: 'Ran off during a walk. Still missing.' }])
    expect((await s.pairs()).counts).toMatchObject({ lostPosts: 0, pairs: 0 })

    expect((await s.send('DELETE', `/api/posts/${foundId}`)).status).toBe(204)
    expect(s.store.repo.getListing(foundId)).toBeNull()
    // Only a saved post can be marked or deleted here.
    expect((await s.send('DELETE', `/api/posts/${foundId}`)).status).toBe(404)
    const strayId = s.store.repo.listListings({ includeGone: true }).items.find((l) => l.sourceKey === 'S-2')?.id
    expect((await s.send('DELETE', `/api/posts/${strayId}`)).status).toBe(404)
  })

  it('never pairs two posts of one dog, and shows a dog posted twice once', async () => {
    const s = setup()
    s.store.repo.upsertListing(stray('S-1'), T0)
    const found = { ...lostLine, key: 'zb-201', link: 'https://board.example.org/found/201', kind: 'found' as const }
    const body = await s.save([
      found,
      { ...found, key: 'yb-5', link: 'https://other.example.net/found/5', sameAs: 'zb-201' },
      { ...lostLine, key: 'zb-301', link: 'https://board.example.org/lost/301', sameAs: 'nobody' },
    ])
    expect(body.results.map((r) => r.sameAs)).toEqual([null, 'linked', 'not-found'])
    const list = await s.pairs()
    // The lost post pairs with the stray and with the found dog once, though it was posted twice.
    const others = list.items.map((i) => i.listing.sourceKey)
    expect(others.filter((k) => k.includes('found/')).length).toBe(1)
    expect(others).toContain('S-1')
  })

  it('keeps one listing for a post whose link a list read holds, and adds what the post knows', async () => {
    const s = setup()
    const link = 'https://strays.example.com/animal/S-7'
    // A copy saved by a look before the list was read: the same dog held twice.
    const copy = await s.save([{ key: 'zb-7', link, kind: 'shelter-stray', extra: 'At the pound since Monday.' }])
    const strayId = s.store.repo.upsertListing(stray('S-7', { text: 'Brought in by a neighbour.' }), T0).id
    expect(s.store.repo.counts().listings).toBe(2)

    const body = await s.save([
      {
        key: 'zb-7',
        link: `${link}?utm_source=share`,
        kind: 'shelter-stray',
        extra: 'Brought in by a neighbour.',
        marks: 'notch in the left ear',
      },
    ])
    expect(body.counts).toEqual({ saved: 0, updated: 0, merged: 1, unchanged: 0, refused: 0 })
    expect(body.searched).toBe(true)
    expect(body.results[0]).toMatchObject({ outcome: 'merged', id: strayId, kind: 'shelter-stray' })
    // The copy is folded in: one listing, with the post's marks and none of its words twice.
    expect(s.store.repo.getListing(copy.results[0]?.id ?? 0)).toBeNull()
    expect(s.store.repo.counts().listings).toBe(1)
    const text = s.store.repo.getListing(strayId)?.text ?? ''
    expect(text).toContain('Marks: notch in the left ear')
    expect(text.split('Brought in by a neighbour.')).toHaveLength(2)

    // A later read of the list replaces its own words and keeps the post's.
    s.store.repo.upsertListing(stray('S-7', { text: 'Waiting for its owner.' }), T0)
    expect(s.store.repo.getListing(strayId)?.text).toContain('Marks: notch in the left ear')
    // The same link pasted by hand, with no key, is the same post.
    const again = await s.save([{ link, kind: 'shelter-stray', marks: 'notch in the left ear' }])
    expect(again.results[0]).toMatchObject({ outcome: 'unchanged', id: strayId })
    expect(again.searched).toBe(false)
  })

  it('gives a list listing what its card leaves out and its post knew: breed, colour, a stray (#31)', async () => {
    const s = setup()
    const link = 'https://strays.example.com/animal/S-9'
    // A card as a shelter's own page gives it: no breed, no colour, and no word on how the dog came in.
    const bare = (colors: string[] = []) =>
      stray('S-9', { kind: 'unknown', traits: { breeds: [], colors, size: 'large', sex: 'male', age: 'adult' } })
    const strayId = s.store.repo.upsertListing(bare(), T0).id
    const listing = () => s.store.repo.getListing(strayId)
    const paired = async () => (await s.pairs()).items.map((i) => i.listing.id)
    const held = async () =>
      ((await (await s.send('GET', '/api/pairs?by=held')).json()) as HeldPairList).rows.map((r) => r.held.listing.id)
    // Bare, it is no lost post's likely pair and nobody's held dog.
    await s.save([lostLine])
    expect(await paired()).toEqual([])
    expect(await held()).toEqual([])

    const post: SavedPostBody = {
      key: 'zb-9',
      link,
      kind: 'shelter-stray',
      breed: 'Lab mix',
      color: 'black, red collar',
    }
    expect((await s.save([post])).results[0]).toMatchObject({ outcome: 'merged', id: strayId, kind: 'shelter-stray' })
    expect(listing()).toMatchObject({
      kind: 'shelter-stray',
      traits: { breeds: ['lab mix'], colors: ['black'], sex: 'male' },
    })
    expect(s.store.repo.listListings({ kind: 'shelter-stray' }).items.map((l) => l.id)).toEqual([strayId])
    expect(await paired()).toEqual([strayId])
    expect(await held()).toEqual([strayId])

    // The next read of the list names none of it, and takes none of it away.
    s.store.repo.upsertListing(bare(), T0)
    expect(listing()).toMatchObject({ kind: 'shelter-stray', traits: { breeds: ['lab mix'], colors: ['black'] } })
    // A card that names its own colour is believed over the post.
    s.store.repo.upsertListing(bare(['tan']), T0)
    expect(listing()?.traits).toMatchObject({ breeds: ['lab mix'], colors: ['tan'] })

    // Taking the post out takes what it knew with its words.
    s.store.repo.upsertListing(bare(), T0)
    expect((await s.send('DELETE', `/api/posts/${strayId}`)).status).toBe(204)
    expect(listing()).toMatchObject({ kind: 'unknown', traits: { breeds: [], colors: [] } })
  })

  it("never marks a pound's stray reunited for a post, and takes a merged post back", async () => {
    const s = setup()
    const link = 'https://strays.example.com/animal/S-7'
    const strayId = s.store.repo.upsertListing(stray('S-7'), T0).id
    const post: SavedPostBody = {
      key: 'zb-7',
      link,
      kind: 'shelter-stray',
      status: 'reunited',
      marks: 'notch in the left ear',
    }
    expect((await s.save([post])).results[0]).toMatchObject({ outcome: 'merged', id: strayId })
    // The list says when its dog has left: a post's reunited mark never takes it off the searches.
    expect(s.store.repo.getListing(strayId)?.reunitedAt).toBeNull()
    expect(s.store.repo.getListing(strayId)?.text).toContain('notch in the left ear')

    // Deleting the post takes its words out and leaves the pound's listing.
    expect((await s.send('DELETE', `/api/posts/${strayId}`)).status).toBe(204)
    expect(s.store.repo.getListing(strayId)?.text ?? '').not.toContain('notch')
    expect((await s.send('DELETE', `/api/posts/${strayId}`)).status).toBe(404)

    // Not looked at again for 90 days, the post's words go on a saved post's line, and the listing stays.
    await s.save([post])
    expect(s.store.repo.pruneExpired('2027-03-15T18:00:00.000Z').postWords).toBe(0)
    const pruned = s.store.repo.pruneExpired('2027-03-17T18:00:00.000Z')
    expect(pruned).toMatchObject({ listings: 0, postWords: 1 })
    expect(s.store.repo.getListing(strayId)?.text ?? '').not.toContain('notch')
  })

  it('takes the link as a post, and a key only to tell apart the posts of a shared page', async () => {
    const s = setup()
    const post = (key: string | undefined, link: string): SavedPostBody => ({
      key,
      link,
      kind: 'found',
      extra: 'Found a dog.',
    })
    const ids = (body: SavePostsResult) => body.results.map((r) => r.id)
    const outcomes = (body: SavePostsResult) => body.results.map((r) => r.outcome)

    // A keyed post and one with no key at a link that holds one post are that post, in either order.
    const a = 'https://board.example.org/found/30'
    const keyedFirst = await s.save([post('zb-30', a)])
    const plain = await s.save([{ ...post(undefined, a), extra: 'Found a dog. Still here.' }])
    expect(plain.results[0]).toMatchObject({ outcome: 'updated', id: keyedFirst.results[0]?.id })
    const b = 'https://board.example.org/found/40'
    const plainFirst = await s.save([post(undefined, b)])
    const keyed = await s.save([post('zb-40', b)])
    expect(keyed.results[0]).toMatchObject({ outcome: 'updated', id: plainFirst.results[0]?.id })
    // It keeps the key: a sameAs names it by that key.
    const named = await s.save([{ ...post('yb-4', 'https://other.example.net/found/4'), sameAs: 'zb-40' }])
    expect(named.results[0]?.sameAs).toBe('linked')

    // Two keys at one link are two posts, whichever comes first, and stay two.
    const c = 'https://board.example.org/found/list'
    const first = await s.save([post('zb-51', c)])
    const second = await s.save([post('zb-52', c)])
    expect(outcomes(second)).toEqual(['saved'])
    expect(ids(second)).not.toEqual(ids(first))
    expect(outcomes(await s.save([post('zb-51', c), post('zb-52', c)]))).toEqual(['unchanged', 'unchanged'])
    expect(s.store.repo.counts().listings).toBe(5)

    // A keyed post goes into the one listing a list read holds at its link, unless another key is
    // sent with it or held at that link.
    const strayId = s.store.repo.upsertListing(stray('S-8'), T0).id
    const merged = await s.save([post('zb-8', 'https://strays.example.com/animal/S-8')])
    expect(merged.results[0]).toMatchObject({ outcome: 'merged', id: strayId })
    s.store.repo.upsertListing(stray('S-9'), T0)
    const sent = await s.save([
      post('zb-91', 'https://strays.example.com/animal/S-9'),
      post('zb-92', 'https://strays.example.com/animal/S-9'),
    ])
    expect(outcomes(sent)).toEqual(['saved', 'saved'])
    const early = await s.save([post('zb-101', 'https://strays.example.com/animal/S-10')])
    s.store.repo.upsertListing(stray('S-10'), T0)
    const late = await s.save([post('zb-102', 'https://strays.example.com/animal/S-10')])
    expect(outcomes(late)).toEqual(['saved'])
    expect(outcomes(await s.save([post('zb-101', 'https://strays.example.com/animal/S-10')]))).toEqual(['unchanged'])
    expect(ids(early)).not.toEqual(ids(late))
    expect(s.store.repo.counts().listings).toBe(12)
  })

  it('links a sameAs whatever the order in the file, and when the older post comes in a later batch', async () => {
    const s = setup()
    const found = { ...lostLine, kind: 'found' as const, sameAs: undefined }
    const older = { ...found, key: 'zb-900', link: 'https://board.example.org/found/900' }
    const newer = { ...found, key: 'yb-9', link: 'https://other.example.net/found/9', sameAs: 'zb-900' }
    const late = { ...found, key: 'xc-3', link: 'https://third.example.com/found/3', sameAs: 'zb-950' }
    const first = await s.save([newer, older, late, lostLine])
    expect(first.results.map((r) => r.sameAs)).toEqual(['linked', null, 'not-found', null])
    const sameAsOf = (id: number | null) =>
      (s.store.db.prepare('SELECT same_as_id FROM listings WHERE id = ?').get(id ?? 0) as { same_as_id: number | null })
        .same_as_id
    expect(sameAsOf(first.results[0]?.id ?? null)).toBe(first.results[1]?.id)
    expect(sameAsOf(first.results[2]?.id ?? null)).toBeNull()

    // The older record of the third post comes in a later batch, and is linked then.
    const later = await s.save([{ ...found, key: 'zb-950', link: 'https://board.example.org/found/950' }])
    expect(sameAsOf(first.results[2]?.id ?? null)).toBe(later.results[0]?.id)
    // The lost post's pairs show each of the two dogs once.
    const shown = (await s.pairs()).items.map((i) => i.listing.sourceKey)
    expect(shown.filter((k) => k.endsWith('#zb-900') || k.endsWith('#yb-9'))).toHaveLength(1)
    expect(shown.filter((k) => k.endsWith('#zb-950') || k.endsWith('#xc-3'))).toHaveLength(1)
  })

  it('names nothing by a key that posts on two pages carry', async () => {
    const s = setup()
    const found = (key: string, link: string, sameAs?: string): SavedPostBody => ({
      key,
      link,
      kind: 'found',
      extra: 'Found a dog.',
      sameAs,
    })
    await s.save([found('1', 'https://board.example.org/page-a'), found('1', 'https://other.example.net/page-b')])
    const body = await s.save([
      found('n1', 'https://third.example.com/1', '1'),
      found('n2', 'https://third.example.com/2', 'https://board.example.org/page-a#1'),
    ])
    // A key is a page's own: two pages' key 1 names neither. The page's link with the key names one.
    expect(body.results.map((r) => r.sameAs)).toEqual(['not-found', 'linked'])
  })

  it('names nothing by a link that several keyed posts share', async () => {
    const s = setup()
    const found = (key: string, link: string, sameAs?: string): SavedPostBody => ({
      key,
      link,
      kind: 'found',
      extra: 'Found a dog.',
      sameAs,
    })
    await s.save([found('k1', 'https://board.example.org/list'), found('k2', 'https://board.example.org/list')])
    const body = await s.save([
      found('n1', 'https://third.example.com/1', 'https://board.example.org/list'),
      found('n2', 'https://third.example.com/2', 'https://board.example.org/list#k2'),
    ])
    expect(body.results.map((r) => r.sameAs)).toEqual(['not-found', 'linked'])
    const sameAsOf = (id: number | null) =>
      (s.store.db.prepare('SELECT same_as_id FROM listings WHERE id = ?').get(id ?? 0) as { same_as_id: number | null })
        .same_as_id
    expect(sameAsOf(body.results[0]?.id ?? null)).toBeNull()
  })

  it('takes a saved post that names a swept listing by its link as the same dog, and shows the two once', async () => {
    const s = setup()
    const strayId = s.store.repo.upsertListing(stray('S-1'), T0).id
    const found = {
      ...lostLine,
      key: undefined,
      kind: 'found' as const,
      link: 'https://other.example.net/found/12',
      sameAs: 'https://strays.example.com/animal/S-1',
    }
    const body = await s.save([found, lostLine])
    expect(body.results[0]?.sameAs).toBe('linked')
    const list = await s.pairs()
    const ofLost = list.items.filter((i) => i.lost.id === body.results[1]?.id)
    expect(ofLost).toHaveLength(1)
    expect([strayId, body.results[0]?.id]).toContain(ofLost[0]?.listing.id)
  })

  it('takes a 24PetConnect dog as one dog through any of its lists, saved before or after the read (#105)', async () => {
    const s = setup()
    // A made-up shelter code and animal number: the adoptable list's page and the stray list's.
    const adoptable = 'https://24petconnect.com/XmplAdoptablePets/Details/XMPL/A000001'
    const strayPage = 'https://24petconnect.com/XmplStrayPets/Details/XMPL/A000001'
    const first = await s.save([lostLine, { key: 'pc-1', link: adoptable, kind: 'shelter-stray', breed: 'Lab mix' }])
    const [lost, copy] = [first.results[0]?.id ?? 0, first.results[1]?.id ?? 0]
    expect(s.store.repo.giveVerdict(lost, copy, { verdict: 'likely', note: 'The same white chest' }, T0).ok).toBe(true)

    // The sweep then reads the dog on the stray list: the post goes into that listing, its verdict with it.
    const strayId = s.store.repo.upsertListing(stray('A000001', { url: strayPage }), T0).id
    expect((await s.send('POST', '/api/pairs', {})).status).toBe(200)
    expect(s.store.repo.getListing(copy)).toBeNull()
    expect(s.store.repo.counts().listings).toBe(2)
    const list = await s.pairs()
    expect(list.items.map((i) => [i.lost.id, i.listing.id, i.verdict?.verdict, i.verdict?.note])).toEqual([
      [lost, strayId, 'likely', 'The same white chest'],
    ])

    // A post saved later through either list's page goes into it too, and a sameAs by either names it.
    const again = await s.save([{ link: adoptable, kind: 'shelter-stray', marks: 'notch in the left ear' }])
    expect(again.results[0]).toMatchObject({ outcome: 'merged', id: strayId })
    // The page the site's own search opens names the same dog (#31).
    const searched = 'https://24petconnect.com/DetailsMain/XMPL/A000001'
    const third = await s.save([{ link: searched, kind: 'shelter-stray', marks: 'white toes on the back feet' }])
    expect(third.results[0]).toMatchObject({ outcome: 'merged', id: strayId })
    const named = await s.save([
      { ...lostLine, key: 'zb-9', kind: 'found', link: 'https://other.example.net/f/9', sameAs: adoptable },
    ])
    expect(named.results[0]?.sameAs).toBe('linked')
    const held = (await (await s.send('GET', '/api/pairs?by=held')).json()) as HeldPairList
    expect(held.rows.map((r) => r.held.listing.id)).toEqual([strayId])
  })

  it('prunes a saved post nobody looked at for 90 days', async () => {
    const s = setup()
    await s.save([lostLine])
    expect(s.store.repo.pruneExpired('2027-03-15T18:00:00.000Z').listings).toBe(0)
    expect(s.store.repo.pruneExpired('2027-03-17T18:00:00.000Z').listings).toBe(1)
  })

  it('reads a pasted post without storing it, and logs no word of any post', async () => {
    const s = setup()
    const res = await s.send('POST', '/api/posts/read', { text: 'Lost black lab mix in Blaine yesterday.' })
    expect(res.status).toBe(200)
    expect((await res.json()) as PostRead).toMatchObject({ kind: 'lost', town: 'Blaine', day: '2026-12-15' })
    expect(s.store.repo.counts().listings).toBe(0)
    await s.save([lostLine])
    expect(s.lines.some((l) => /^posts: saved=1 updated=0 merged=0 unchanged=0 refused=0 ms=\d+$/.test(l))).toBe(true)
    for (const l of s.lines) expect(l).not.toMatch(/blaine|minneapolis|quux|lab|black|river|board|example|zb-101/i)
  })
})
