import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  type FetchedPage,
  FetchFailed,
  MACC_STRAYS_URL,
  maccFound,
  maccLost,
  maccStrays,
  parseMaccStrays,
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

const detailFixture = readFileSync(join(fixtures, 'macc-stray-detail.html.txt'), 'utf8')
const DESCRIPTION = 'My name is Zorbulon.<br>I am a spayed female, white and brindle Quux Hound mix.'

/** A dog's own page, from the made-up detail page, with its id and its description's words. */
const dogPage = (id: string, description: string) =>
  detailFixture.replace('Z900001', id).replace(DESCRIPTION, description)

/** The pages of the three dogs on the list fixture. Z900003's card gives no breed, so its colour stays unknown. */
const DOGS: Record<string, string> = {
  Z900001: detailFixture,
  Z900002: dogPage('Z900002', 'My name is Blorp.<br>I am a neutered male, black and tan Zorbulon Terrier.'),
  Z900003: dogPage('Z900003', 'I am a male, grey dog.'),
}

/** A made-up list of `n` Quux Hounds on one page, ids Z900001 up. */
function listOf(n: number): string {
  const cards = Array.from({ length: n }, (_, i) => {
    const id = `Z${900001 + i}`
    return (
      `<div class="gridResult" tabindex="0" id="Result_${id}" onclick="Details('MACCStrayPets', 'ZZPL', '${id}')">` +
      '<span class="text_Animaltype results">Dog</span><span class="text_Breed results">Quux Hound</span></div>'
    )
  })
  return `<html><body><h3 id="AnimalCountHeader">Animals: 1 - ${n} of ${n}</h3>${cards.join('')}</body></html>`
}

/**
 * A fake 24PetConnect: the list's address answers the next of `lists`, and a dog's own page
 * answers `dog(id)`, or throws what it gives. It keeps every address it was asked for.
 */
function fakeSite(lists: string[], dog: (id: string) => string | Error = (id) => DOGS[id] ?? '') {
  const asked: string[] = []
  const fetcher: SharedFetcher = {
    forSource: () => ({
      get: async (url, options): Promise<FetchedPage> => {
        asked.push(url)
        const id = /\/Details\/[^/]+\/([^/]+)$/.exec(url)?.[1]
        if (id === undefined) return { url, status: 200, contentType: 'text/html', body: lists.shift() ?? '' }
        // A dog's page is always asked for with what its content looks like.
        expect(options?.holds).toBeInstanceOf(RegExp)
        const answer = dog(id)
        if (answer instanceof Error) throw answer
        return { url, status: 200, contentType: 'text/html', body: answer }
      },
    }),
  }
  return { fetcher, asked, dogsAsked: () => asked.filter((u) => u.includes('/Details/')) }
}

describe('macc-strays in the sweep', () => {
  it('marks a dog missing from the next full read as gone', async () => {
    const store = tempStore()
    store.repo.syncSources(registryEntries)
    const site = fakeSite([fixture, without('Z900002')])
    let clock = Date.parse('2026-01-10T12:00:00.000Z')
    const deps = {
      repo: store.repo,
      collectors: [maccStrays],
      fetcher: site.fetcher,
      now: () => new Date(clock),
      log: () => {},
    }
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

  it("reads each dog's colour words from its own page once, ever, and a later list read keeps them (#33)", async () => {
    const store = tempStore()
    store.repo.syncSources(registryEntries)
    // A dog stored before dogs' pages were read: it gets its one read too.
    const [first] = parseMaccStrays({ url: MACC_STRAYS_URL, status: 200, contentType: 'text/html', body: fixture })
    if (first !== undefined) store.repo.upsertListing(first, '2026-01-09T12:00:00.000Z')
    const site = fakeSite([fixture, fixture, fixture])
    let clock = Date.parse('2026-01-10T12:00:00.000Z')
    const lines: string[] = []
    const deps = {
      repo: store.repo,
      collectors: [maccStrays],
      fetcher: site.fetcher,
      now: () => new Date(clock),
      log: (l: string) => lines.push(l),
    }
    const colours = () => Object.fromEntries(store.repo.listListings().items.map((l) => [l.sourceKey, l.traits.colors]))

    await runSweep(deps)
    expect(site.dogsAsked()).toEqual([
      'https://24petconnect.com/MACCStrayPets/Details/ZZPL/Z900001',
      'https://24petconnect.com/MACCStrayPets/Details/ZZPL/Z900002',
      'https://24petconnect.com/MACCStrayPets/Details/ZZPL/Z900003',
    ])
    expect(colours()).toEqual({ Z900001: ['white', 'brindle'], Z900002: ['black', 'tan'], Z900003: [] })
    expect(store.repo.listSweeps()[0]?.counts).toMatchObject({ listingsNew: 2, listingsUpdated: 1 })

    // The next reads ask for the list only: every dog's page was read, a colour or not.
    for (const _ of [1, 2]) {
      clock += 30 * 60_000
      await runSweep(deps)
    }
    expect(site.dogsAsked()).toHaveLength(3)
    expect(site.asked).toHaveLength(6)
    expect(colours()).toEqual({ Z900001: ['white', 'brindle'], Z900002: ['black', 'tan'], Z900003: [] })
    expect(store.repo.listSweeps()[0]?.counts).toMatchObject({ listingsSeen: 3, listingsUpdated: 0 })
    for (const line of lines) expect(line).not.toMatch(/white|brindle|black|tan\b|quux|zorbulon|blorp/i)
  })

  it('reads at most 20 dogs’ pages in one read, and asks again for a page that failed', async () => {
    const store = tempStore()
    store.repo.syncSources(registryEntries)
    let failOnce = true
    const site = fakeSite([listOf(25), listOf(25), listOf(25)], (id) => {
      if (id === 'Z900003' && failOnce) {
        failOnce = false
        return new FetchFailed('http-500')
      }
      return dogPage(id, 'I am a male, red Quux Hound.')
    })
    let clock = Date.parse('2026-01-10T12:00:00.000Z')
    const deps = {
      repo: store.repo,
      collectors: [maccStrays],
      fetcher: site.fetcher,
      now: () => new Date(clock),
      log: () => {},
    }
    const coloured = () => store.repo.listListings().items.filter((l) => l.traits.colors.length > 0).length

    await runSweep(deps)
    expect(site.dogsAsked()).toHaveLength(20)
    expect(store.repo.listListings().items).toHaveLength(25)
    expect(coloured()).toBe(19)
    // A failed dog's page fails no list read: nothing is gone, and the sweep keeps no error for it.
    expect(store.repo.listSweeps()[0]?.counts).toMatchObject({ listingsNew: 25, listingsGone: 0 })
    expect(store.repo.listSweeps()[0]?.errors).toEqual([])

    clock += 30 * 60_000
    await runSweep(deps)
    expect(site.dogsAsked().slice(20)).toEqual(
      ['Z900003', 'Z900021', 'Z900022', 'Z900023', 'Z900024', 'Z900025'].map(
        (id) => `https://24petconnect.com/MACCStrayPets/Details/ZZPL/${id}`,
      ),
    )
    expect(coloured()).toBe(25)

    clock += 30 * 60_000
    await runSweep(deps)
    expect(site.dogsAsked()).toHaveLength(26)
  })

  it('never asks again for a page that failed for good, so the dogs after it get their read', async () => {
    const store = tempStore()
    store.repo.syncSources(registryEntries)
    const gone = new Set(['Z900001', 'Z900002', 'Z900003'])
    const site = fakeSite([listOf(5), listOf(5), listOf(5)], (id) =>
      gone.has(id) ? new FetchFailed('http-404') : dogPage(id, 'I am a male, red Quux Hound.'),
    )
    let clock = Date.parse('2026-01-10T12:00:00.000Z')
    const deps = {
      repo: store.repo,
      collectors: [maccStrays],
      fetcher: site.fetcher,
      now: () => new Date(clock),
      log: () => {},
    }
    const coloured = () => store.repo.listListings().items.filter((l) => l.traits.colors.length > 0).length

    // Three failures stop the first read before the fourth dog.
    await runSweep(deps)
    expect(site.dogsAsked()).toHaveLength(3)
    expect(coloured()).toBe(0)

    clock += 30 * 60_000
    await runSweep(deps)
    expect(site.dogsAsked().slice(3)).toEqual(
      ['Z900004', 'Z900005'].map((id) => `https://24petconnect.com/MACCStrayPets/Details/ZZPL/${id}`),
    )
    expect(coloured()).toBe(2)

    clock += 30 * 60_000
    await runSweep(deps)
    expect(site.dogsAsked()).toHaveLength(5)
  })

  it("stops the read and blocks the site when a dog's page is a challenge", async () => {
    const store = tempStore()
    store.repo.syncSources(registryEntries)
    const site = fakeSite([fixture], () => new SourceBlocked('challenge'))
    await runSweep({
      repo: store.repo,
      collectors: [maccStrays, maccFound],
      fetcher: site.fetcher,
      now: () => new Date('2026-01-10T12:00:00.000Z'),
      log: () => {},
    })
    expect(site.asked).toHaveLength(2)
    expect(store.repo.listListings().items).toHaveLength(0)
    expect(store.repo.getSource('macc-strays')).toMatchObject({ status: 'blocked', blockedReason: 'challenge' })
    expect(store.repo.getSource('macc-found-by-residents')?.status).toBe('blocked')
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
