import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { findTown, type ListingCandidateInput, type PairList } from '@jillandseek/core'
import { afterEach, describe, expect, it } from 'vitest'
import { createFakeAiClient } from '../ai/fake.ts'
import { createApp } from '../app.ts'
import { openStore } from '../db/store.ts'
import { DEFAULT_PORT } from '../settings.ts'

// The Lost posts routes (ADR-0008). Every post here is made up; the towns are public Census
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
