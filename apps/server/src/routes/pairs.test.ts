import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  findTown,
  type HeldPairList,
  type ListingCandidateInput,
  type PairList,
  SAVED_POSTS_SOURCE,
  type SaveVerdictsResult,
} from '@jillandseek/core'
import { registryEntries } from '@jillandseek/sources'
import { afterEach, describe, expect, it } from 'vitest'
import { createFakeAiClient } from '../ai/fake.ts'
import { createApp } from '../app.ts'
import { openStore } from '../db/store.ts'
import { DEFAULT_PORT } from '../settings.ts'

// The Lost posts routes (ADR-0008) and the verdicts on their pairs (ADR-0012). Every post here is made up; the towns are public Census
// names from the towns table.

const T0 = '2026-01-10T12:00:00.000Z'
const OWN = `127.0.0.1:${DEFAULT_PORT}`
const cleanups: (() => void)[] = []
afterEach(() => {
  for (const c of cleanups.splice(0).reverse()) c()
})

function setup() {
  const home = mkdtempSync(join(tmpdir(), 'jill-pairs-'))
  const store = openStore({
    home,
    retention: { keepGoneDays: 90, keepFoundDays: 30 },
    now: () => new Date(T0),
    log: () => {},
  })
  cleanups.push(
    () => rmSync(home, { recursive: true, force: true }),
    () => store.close(),
  )
  const lines: string[] = []
  const app = createApp({
    repo: store.repo,
    now: () => new Date(T0),
    version: '0.1.0',
    schemaVersion: store.schemaVersion,
    dataHomeWritable: () => true,
    ai: createFakeAiClient({ fail: 'ai_off', status: { enabled: false } }),
    ports: [DEFAULT_PORT],
    log: (l) => lines.push(l),
  })
  const request = (path: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers)
    if (!headers.has('host')) headers.set('host', OWN)
    return app.request(`http://${OWN}${path}`, { ...init, headers })
  }
  return { request, store, lines }
}

const rerun = { method: 'POST', headers: { 'content-type': 'application/json', 'x-jill-and-seek': '1' }, body: '{}' }

function place(name: string) {
  const t = findTown(name)
  if (t === null) throw new Error('a town from the table')
  return { town: t.name, lat: t.lat, lon: t.lon, placePrecision: 'town' as const }
}

function withPosts(store: ReturnType<typeof setup>['store']) {
  store.repo.syncSources([
    {
      id: 'example-board',
      name: 'Example Board',
      url: 'https://board.example.com/',
      region: 'Zorbulon County',
      listingKinds: ['lost', 'found'],
      access: 'link',
    },
  ])
  const post = (key: string, extra: Partial<ListingCandidateInput>) =>
    store.repo.upsertListing(
      {
        sourceId: 'example-board',
        sourceKey: key,
        url: `https://board.example.com/posts/${key}`,
        kind: 'found',
        species: 'dog',
        postedAt: '2026-01-09T12:00:00.000Z',
        ...place('Afton'),
        traits: { breeds: ['labrador'], colors: ['yellow'], size: 'large' },
        ...extra,
      },
      T0,
    ).id
  return {
    lost: post('L-1', { kind: 'lost', postedAt: '2026-01-08T12:00:00.000Z' }),
    near: post('F-near', {}),
    farther: post('F-farther', place('Hastings')),
  }
}

describe('the Lost posts routes', () => {
  it('serves nothing before the first run, then the pairs best first after the page’s re-run', async () => {
    const { request, store, lines } = setup()
    const empty = await request('/api/pairs')
    expect(empty.status).toBe(200)
    expect(await empty.json()).toEqual({
      items: [],
      counts: { lostPosts: 0, others: 0, pairs: 0, pairedLostPosts: 0 },
      lastRun: null,
      verdicts: { ruledOut: 0, maybe: 0, likely: 0 },
      page: { at: 1, of: 1 },
    })

    const ids = withPosts(store)
    const res = await request('/api/pairs', rerun)
    expect(res.status).toBe(200)
    const body = (await res.json()) as PairList
    expect(body.lastRun).toEqual({ ranAt: T0, lostPosts: 1, compared: 2, kept: 2 })
    expect(body.counts).toEqual({ lostPosts: 1, others: 2, pairs: 2, pairedLostPosts: 1 })
    expect(body.items.map((i) => i.listing.id)).toEqual([ids.near, ids.farther])
    for (const i of body.items) {
      expect(i.lost).toMatchObject({ id: ids.lost, kind: 'lost' })
      expect(i.pair.reasons.length).toBeGreaterThan(0)
    }
    expect(await (await request('/api/pairs')).json()).toEqual(body)

    // Counts and timings only: no post's words, place or address.
    expect(lines.some((l) => /^pairs: ran lost=1 compared=2 kept=2 failed=0 ms=\d+$/.test(l))).toBe(true)
    for (const l of lines) expect(l).not.toMatch(/afton|hastings|example|labrador|L-1|F-near/i)
  })

  it('refuses a re-run without the header, as a form or from another site, and answers a code when it fails', async () => {
    const { request, store } = setup()
    expect((await request('/api/pairs', { ...rerun, headers: { 'content-type': 'application/json' } })).status).toBe(
      403,
    )
    const form = { ...rerun, headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-jill-and-seek': '1' } }
    expect((await request('/api/pairs', form)).status).toBe(415)
    const foreign = { ...rerun, headers: { ...rerun.headers, origin: 'https://attacker.example' } }
    expect((await request('/api/pairs', foreign)).status).toBe(403)
    expect(store.repo.listPairs().lastRun).toBeNull()

    store.repo.pairLostListings = () => {
      throw new Error('made-up failure')
    }
    const failed = await request('/api/pairs', rerun)
    expect(failed.status).toBe(500)
    expect(await failed.text()).toBe(JSON.stringify({ error: { code: 'pair-error' } }))
  })
})

describe('the verdict routes', () => {
  const send = (method: string, body: unknown) => ({
    method,
    headers: { 'content-type': 'application/json', 'x-jill-and-seek': '1' },
    body: JSON.stringify(body),
  })

  it('gives a pair a verdict with a note, takes it back, and logs no note', async () => {
    const { request, store, lines } = setup()
    const ids = withPosts(store)
    store.repo.pairLostListings(T0)
    const path = `/api/pairs/${ids.lost}/${ids.near}/verdict`

    const given = await request(path, send('POST', { verdict: 'not-it', note: 'Its tail is docked' }))
    expect(given.status).toBe(200)
    expect(await given.json()).toEqual({ verdict: 'not-it', note: 'Its tail is docked', decidedAt: T0 })
    const list = (await (await request('/api/pairs')).json()) as PairList
    expect(list.items.map((i) => i.listing.id)).toEqual([ids.farther])
    expect(list.verdicts.ruledOut).toBe(1)
    const all = (await (await request('/api/pairs?ruledOut=true')).json()) as PairList
    expect(all.items.map((i) => [i.listing.id, i.verdict?.verdict ?? null])).toEqual([
      [ids.farther, null],
      [ids.near, 'not-it'],
    ])

    expect((await request(path, send('DELETE', {}))).status).toBe(204)
    expect((await request(path, send('DELETE', {}))).status).toBe(404)
    expect(store.repo.listPairs().verdicts.ruledOut).toBe(0)

    // Refused: a word that is no verdict, a note too long, a pair of two found dogs, and no header.
    expect((await request(path, send('POST', { verdict: 'same-dog' }))).status).toBe(400)
    expect((await request(path, send('POST', { verdict: 'maybe', note: 'x'.repeat(301) }))).status).toBe(400)
    const twoFound = await request(`/api/pairs/${ids.near}/${ids.farther}/verdict`, send('POST', { verdict: 'maybe' }))
    expect(await twoFound.json()).toEqual({ error: { code: 'not-a-pair' } })
    const bare = { ...send('POST', { verdict: 'maybe' }), headers: { 'content-type': 'application/json' } }
    expect((await request(path, bare)).status).toBe(403)

    expect(lines).toContain(`verdicts: given lost=${ids.lost} listing=${ids.near} verdict=not-it`)
    for (const l of lines) expect(l).not.toMatch(/docked/i)
  })

  it('saves a look’s good line, by link or by key, and names each line it could not place', async () => {
    const { request, store, lines } = setup()
    const ids = withPosts(store)
    store.repo.syncSources([...registryEntries.filter((e) => e.id === SAVED_POSTS_SOURCE)])
    // A post a look saved with its own short key, on a page that holds more than one post.
    const [saved] = store.repo.savePosts(
      [
        {
          site: 'Example group',
          link: 'https://group.example.net/page/1',
          key: 'k-7',
          kind: 'sighting',
          date: '2026-01-09',
          town: 'Afton',
          breed: 'labrador',
          color: 'yellow',
          size: 'large',
        },
      ],
      T0,
    )
    const keyed = saved?.id ?? -1

    const res = await request(
      '/api/verdicts',
      send('POST', {
        verdicts: [
          { lost: 'https://board.example.com/posts/L-1?utm_source=x', other: 'k-7', verdict: 'maybe', note: 'Blurry' },
          // The two the other way round: the lost post is put first.
          {
            lost: 'https://board.example.com/posts/F-near',
            other: 'https://board.example.com/posts/L-1',
            verdict: 'not-it',
          },
          { lost: 'https://board.example.com/posts/L-404', other: 'k-7', verdict: 'likely' },
          { lost: 'k-7', verdict: 'likely' },
        ],
      }),
    )
    expect(res.status).toBe(200)
    expect((await res.json()) as SaveVerdictsResult).toEqual({
      results: [
        { outcome: 'saved', code: null, fields: [] },
        { outcome: 'saved', code: null, fields: [] },
        { outcome: 'refused', code: 'not-found', fields: ['lost'] },
        { outcome: 'refused', code: 'invalid', fields: ['other'] },
      ],
      counts: { saved: 2, refused: 2 },
    })
    store.repo.pairLostListings(T0)
    const all = store.repo.listPairs({ ruledOut: true })
    expect(all.items.find((i) => i.listing.id === ids.near)?.verdict?.verdict).toBe('not-it')
    expect(store.repo.takeBackVerdict(ids.lost, keyed)).toBe(true)
    expect(lines).toContain('verdicts: saved=2 refused=2')
  })
})

describe('the pairs by held dog (#105)', () => {
  /** A made-up stray at the example pound, in Afton. */
  const strayOf = (store: ReturnType<typeof setup>['store']) => (key: string, extra: Partial<ListingCandidateInput>) =>
    store.repo.upsertListing(
      {
        sourceId: 'example-board',
        sourceKey: key,
        url: `https://board.example.com/posts/${key}`,
        kind: 'shelter-stray',
        species: 'dog',
        ...place('Afton'),
        traits: { breeds: ['labrador'], colors: ['yellow'], size: 'large' },
        ...extra,
      },
      T0,
    ).id

  it('answers by held dog: the adopter waiting first, then the longest held, a dog held twice once (#105)', async () => {
    const { request, store } = setup()
    const { lost } = withPosts(store)
    // The lost post went missing before every dog here was found or taken in.
    store.db.prepare('UPDATE listings SET posted_at = ? WHERE id = ?').run('2025-12-29T12:00:00.000Z', lost)
    const post = (key: string, extra: Partial<ListingCandidateInput>) =>
      store.repo.upsertListing(
        {
          sourceId: 'example-board',
          sourceKey: key,
          url: `https://board.example.com/posts/${key}`,
          kind: 'shelter-stray',
          species: 'dog',
          ...place('Afton'),
          traits: { breeds: ['labrador'], colors: ['yellow'], size: 'large' },
          ...extra,
        },
        T0,
      ).id
    const waiting = post('S-1', { postedAt: '2026-01-05T12:00:00.000Z' })
    const longest = post('S-2', { postedAt: '2025-12-31T12:00:00.000Z' })
    const gone = post('S-3', { postedAt: '2025-12-30T12:00:00.000Z' })
    const atPound = post('F-1', {
      kind: 'found',
      postedAt: '2026-01-09T12:00:00.000Z',
      text: 'Found her on a made-up road, taken to animal control.',
    })
    // A found post of the stray held longest, linked to it, and the lost post posted twice.
    const copy = post('F-2', { kind: 'found', text: 'Found him, he is at the pound now.' })
    const lostAgain = post('L-2', { kind: 'lost', postedAt: '2025-12-29T12:00:00.000Z' })
    const set = (sql: string, ...args: (string | number)[]) => store.db.prepare(sql).run(...args)
    set('UPDATE listings SET same_as_id = ? WHERE id = ?', longest, copy)
    set('UPDATE listings SET same_as_id = ? WHERE id = ?', lost, lostAgain)
    set(
      'UPDATE listings SET adoptable_since = ?, adoptable_seen_at = ?, adoptable_pending = 1 WHERE id = ?',
      T0,
      T0,
      waiting,
    )
    expect((await request('/api/pairs', rerun)).status).toBe(200)
    set('UPDATE listings SET gone_at = ? WHERE id = ?', T0, gone)

    const res = await request('/api/pairs?by=held')
    expect(res.status).toBe(200)
    const body = (await res.json()) as HeldPairList
    expect(body.rows.map((r) => [r.held.listing.id, r.held.heldBy, r.held.daysHeld])).toEqual([
      [waiting, 'its-source', 5],
      [longest, 'its-source', 10],
      [atPound, 'pound', 1],
    ])
    // Each row holds the lost dog once, though it is posted twice and the stray is held twice.
    for (const row of body.rows) expect(row.pairs.map((p) => p.lost.id)).toEqual([lost])
    // The two found posts with no words of who has them are not held. The gone stray has no row.
    expect(body.counts).toEqual({ held: 3, heldPaired: 3, lostPosts: 2, pairs: 3 })
    expect(body.page).toEqual({ at: 1, of: 1 })
    expect(body.lastRun?.ranAt).toBe(T0)
  })

  it("orders a held dog's lost posts by verdict, and leaves out a ruled-out one and a dog with only those", async () => {
    const { request, store } = setup()
    const { lost } = withPosts(store)
    const stray = strayOf(store)
    store.db.prepare('UPDATE listings SET posted_at = ? WHERE id = ?').run('2026-01-03T12:00:00.000Z', lost)
    const near = stray('S-near', { postedAt: '2026-01-04T12:00:00.000Z' })
    const far = stray('S-far', { postedAt: '2026-01-05T12:00:00.000Z', ...place('Hastings') })
    const lostFar = stray('L-far', { kind: 'lost', postedAt: '2026-01-03T12:00:00.000Z', ...place('Hastings') })
    store.repo.pairLostListings(T0)
    const held = async (query = '') => (await (await request(`/api/pairs?by=held${query}`)).json()) as HeldPairList
    const lostOf = (body: HeldPairList, dog: number) =>
      body.rows.find((r) => r.held.listing.id === dog)?.pairs.map((p) => [p.lost.id, p.verdict?.verdict ?? null])
    const before = await held()
    expect(lostOf(before, far)?.map(([id]) => id)).toEqual([lostFar, lost])
    // Held six days and five, the longer hold comes first, until a pair is seen.
    expect(before.rows.map((r) => r.held.listing.id)).toEqual([near, far])

    // A verdict given from the lost post's side shows on the held dog's: likely comes first, and
    // the dog with a pair called likely comes first of the dogs.
    expect(store.repo.giveVerdict(lost, far, { verdict: 'likely' }, T0).ok).toBe(true)
    const judged = await held()
    expect(judged.rows.map((r) => r.held.listing.id)).toEqual([far, near])
    expect(lostOf(judged, far)).toEqual([
      [lost, 'likely'],
      [lostFar, null],
    ])

    // Ruled out, a pair leaves the row, and a dog left with none has no row until asked for.
    expect(store.repo.giveVerdict(lost, near, { verdict: 'not-it' }, T0).ok).toBe(true)
    const nearPairs = lostOf(before, near) ?? []
    for (const [other] of nearPairs) {
      if (other !== lost) store.repo.giveVerdict(Number(other), near, { verdict: 'not-it' }, T0)
    }
    const after = await held()
    expect(after.rows.map((r) => r.held.listing.id)).not.toContain(near)
    expect(after.verdicts).toMatchObject({ likely: 1, ruledOut: nearPairs.length })
    expect(after.counts.heldPaired).toBe(1)
    const all = await held('&ruledOut=true')
    expect(lostOf(all, near)?.every(([, v]) => v === 'not-it')).toBe(true)
  })
})
