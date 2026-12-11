import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  type FetchedPage,
  maccFound,
  maccLost,
  maccStrays,
  registryEntries,
  type SharedFetcher,
  SourceBlocked,
} from '@jillandseek/sources'
import { describe, expect, it } from 'vitest'
import { runSweep } from './sweep.ts'
import { tempStore } from './testStore.ts'

// The real collectors over the made-up fixtures, through a fake fetcher. Nothing reaches the network.

const fixtures = join(
  import.meta.dirname,
  '..',
  '..',
  '..',
  '..',
  'packages',
  'sources',
  'src',
  'collectors',
  'fixtures',
)
const fixture = readFileSync(join(fixtures, 'macc-strays.html.txt'), 'utf8')
const lostFixture = readFileSync(join(fixtures, 'macc-lost.html.txt'), 'utf8')
const EMPTY_LIST = '<html><body><h3 id="AnimalCountHeader">Animals: 0 - 0 of 0</h3></body></html>'

/** The fixture with one dog's card taken out, and the count header to match. */
function without(id: string): string {
  const start = fixture.indexOf(`<div class="gridResult" tabindex="0" id="Result_${id}"`)
  const next = fixture.indexOf('<div class="gridResult"', start + 10)
  const end = next === -1 ? fixture.indexOf('</div>\n    </div>\n  </div>\n</body>') : next
  return (fixture.slice(0, start) + fixture.slice(end)).replace('1 - 3 of 3', '1 - 2 of 2')
}

describe('macc-strays in the sweep', () => {
  it('marks a dog missing from the next full read as gone', async () => {
    const store = tempStore()
    store.repo.syncSources(registryEntries)
    const bodies = [fixture, without('Z900002')]
    let clock = Date.parse('2026-01-10T12:00:00.000Z')
    const fetcher: SharedFetcher = {
      forSource: () => ({
        get: async (url): Promise<FetchedPage> => ({
          url,
          status: 200,
          contentType: 'text/html',
          body: bodies.shift() ?? '',
        }),
      }),
    }
    const deps = { repo: store.repo, collectors: [maccStrays], fetcher, now: () => new Date(clock), log: () => {} }
    await runSweep(deps)
    expect(store.repo.listListings().items).toHaveLength(3)
    clock += 30 * 60_000
    await runSweep(deps)
    const all = store.repo.listListings({ includeGone: true }).items
    expect(all.find((l) => l.sourceKey === 'Z900002')?.goneAt).toBe(new Date(clock).toISOString())
    expect(
      store.repo
        .listListings()
        .items.map((l) => l.sourceKey)
        .sort(),
    ).toEqual(['Z900001', 'Z900003'])
  })
})

describe('macc-lost-reports in the sweep', () => {
  it('marks its lost posts gone when the list says it is empty, and none when the page only reads as nothing', async () => {
    const store = tempStore()
    store.repo.syncSources(registryEntries)
    const bodies = [lostFixture, '<html>changed</html>', EMPTY_LIST]
    let clock = Date.parse('2026-01-20T18:00:00.000Z')
    const fetcher: SharedFetcher = {
      forSource: () => ({
        get: async (url): Promise<FetchedPage> => ({
          url,
          status: 200,
          contentType: 'text/html',
          body: bodies.shift() ?? '',
        }),
      }),
    }
    const deps = { repo: store.repo, collectors: [maccLost], fetcher, now: () => new Date(clock), log: () => {} }
    await runSweep(deps)
    const held = store.repo.listListings().items
    expect(held.map((l) => l.kind)).toEqual(['lost', 'lost'])
    expect(held.find((l) => l.sourceKey === '9200001')?.postedAt).toBe('2026-01-17T12:00:00.000Z')

    // A page with no count line and no cards is a changed page, not an empty list.
    clock += 30 * 60_000
    await runSweep(deps)
    expect(store.repo.listListings().items).toHaveLength(2)
    expect(store.repo.listSweeps()[0]?.counts).toMatchObject({ listingsSeen: 0, listingsGone: 0 })

    clock += 30 * 60_000
    await runSweep(deps)
    expect(store.repo.listListings().items).toHaveLength(0)
    expect(store.repo.listSweeps()[0]?.counts).toMatchObject({ listingsSeen: 0, listingsGone: 2 })
    const gone = store.repo.listListings({ includeGone: true }).items
    expect(gone.map((l) => l.goneAt)).toEqual([new Date(clock).toISOString(), new Date(clock).toISOString()])
  })
})

describe("one site's no", () => {
  it('stops every list read from that site, in the same sweep', async () => {
    const store = tempStore()
    store.repo.syncSources(registryEntries)
    let asked = 0
    const fetcher: SharedFetcher = {
      forSource: () => ({
        get: async (): Promise<FetchedPage> => {
          asked++
          throw new SourceBlocked('http-429')
        },
      }),
    }
    const lines: string[] = []
    const clock = Date.parse('2026-01-20T18:00:00.000Z')
    await runSweep({
      repo: store.repo,
      collectors: [maccStrays, maccFound, maccLost],
      fetcher,
      now: () => new Date(clock),
      log: (l) => lines.push(l),
    })
    expect(asked).toBe(1)
    for (const id of ['macc-strays', 'macc-found-by-residents', 'macc-lost-reports']) {
      expect(store.repo.getSource(id)).toMatchObject({ status: 'blocked', blockedReason: 'http-429' })
    }
    // A source on another host is left as it was.
    expect(store.repo.getSource('animal-humane-society')?.status).toBe('active')
    expect(store.repo.listSweeps()[0]?.errors).toEqual([{ sourceId: 'macc-strays', code: 'blocked-http-429' }])
    expect(lines.filter((l) => l.includes('blocked with=macc-strays'))).toHaveLength(2)
  })
})
