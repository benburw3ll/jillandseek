import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  type FetchedPage,
  registryEntries,
  SHELTER_PAGE_URLS,
  type SharedFetcher,
  shelterPages,
} from '@jillandseek/sources'
import { describe, expect, it } from 'vitest'
import { runSweep } from './sweep.ts'
import { tempStore } from './testStore.ts'

// A real shelter-page collector over the made-up fixture, through a fake fetcher (#31). Nothing
// reaches the network.

const fixture = readFileSync(
  join(
    import.meta.dirname,
    ...['..', '..', '..', '..', 'packages', 'sources', 'src', 'collectors', 'fixtures', 'shelter-page.html.txt'],
  ),
  'utf8',
)
const EMPTY_PAGE = '<html><body><h3 id="AnimalCountHeader">Animals: 0 - 0 of 0</h3></body></html>'
const MINUTE_MS = 60_000

function firstOf<T>(items: readonly T[]): T {
  const [item] = items
  if (item === undefined) throw new Error('an empty list')
  return item
}

describe("a shelter's own page in the sweep (#31)", () => {
  const crossroads = firstOf(shelterPages)
  const url = SHELTER_PAGE_URLS[crossroads.id]

  function setup(pages: string[]) {
    const store = tempStore()
    store.repo.syncSources(registryEntries)
    const asked: string[] = []
    const fetcher: SharedFetcher = {
      forSource: () => ({
        get: async (address): Promise<FetchedPage> => {
          asked.push(address)
          return { url: address, status: 200, contentType: 'text/html', body: pages.shift() ?? '' }
        },
      }),
    }
    let clock = Date.parse('2026-01-20T18:00:00.000Z')
    const deps = { repo: store.repo, collectors: [crossroads], fetcher, now: () => new Date(clock), log: () => {} }
    const listings = () => store.repo.listListings({ includeGone: true }).items
    return { store, asked, deps, listings, later: (minutes: number) => (clock += minutes * MINUTE_MS) }
  }

  it('keeps its dogs with no photo, says they are up for adoption, and asks for no page but the list', async () => {
    const t = setup([fixture])
    await runSweep(t.deps)
    expect(t.asked).toEqual([url])
    expect(t.listings().map((l) => [l.sourceId, l.sourceKey, l.kind, l.placePrecision, l.photoUrls.length])).toEqual(
      expect.arrayContaining([
        ['crossroads-adoptable', '90000001', 'unknown', 'county', 0],
        ['crossroads-adoptable', '90000002', 'shelter-stray', 'county', 0],
        ['crossroads-adoptable', '90000003', 'unknown', 'county', 0],
      ]),
    )
    expect(t.listings()).toHaveLength(3)
    for (const l of t.listings()) {
      expect(l).toMatchObject({ goneAt: null, adoptable: { since: '2026-01-20T18:00:00.000Z', pending: false } })
    }
    expect(t.store.repo.getSource('crossroads-adoptable')?.status).toBe('active')
  })

  it('is read once an hour, and a page that says it is empty marks its dogs gone', async () => {
    const t = setup([fixture, EMPTY_PAGE])
    await runSweep(t.deps)
    t.later(30)
    await runSweep(t.deps)
    // Half an hour on, the page is not due.
    expect(t.asked).toHaveLength(1)
    t.later(30)
    await runSweep(t.deps)
    expect(t.asked).toEqual([url, url])
    expect(t.listings().map((l) => l.goneAt)).toEqual(Array(3).fill('2026-01-20T19:00:00.000Z'))
  })
})
