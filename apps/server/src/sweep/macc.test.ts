import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  collectors,
  type FetchedPage,
  FetchFailed,
  MACC_STRAYS_URL,
  maccAdoptable,
  maccFound,
  maccLost,
  maccStrays,
  parseMaccStrays,
  registryEntries,
  type SharedFetcher,
  SourceBlocked,
} from '@jillandseek/sources'
import { describe, expect, it } from 'vitest'
import { verdictsOf } from '../db/verdicts.ts'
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

/** The made-up ids Z900000 + `from` to Z900000 + `to`, in order. */
const ids = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => `Z${900000 + from + i}`)

/** A made-up list of these Quux Hounds on one page, in this order. */
function listOfIds(list: readonly string[]): string {
  const cards = list.map(
    (id) =>
      `<div class="gridResult" tabindex="0" id="Result_${id}" onclick="Details('MACCStrayPets', 'ZZPL', '${id}')">` +
      '<span class="text_Animaltype results">Dog</span><span class="text_Breed results">Quux Hound</span></div>',
  )
  const n = list.length
  return `<html><body><h3 id="AnimalCountHeader">Animals: 1 - ${n} of ${n}</h3>${cards.join('')}</body></html>`
}

/** A made-up list of `n` Quux Hounds on one page, ids Z900001 up. */
const listOf = (n: number) => listOfIds(ids(1, n))

/** A dog's own page on the stray list. */
const detailUrl = (id: string) => `https://24petconnect.com/MACCStrayPets/Details/ZZPL/${id}`

const HOUR_MS = 60 * 60_000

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

  it("reads each dog's colour words from its own page, and the list reads of the same day keep them (#33)", async () => {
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

    // The next reads ask for the list only: every dog's page was read within the day, a colour or not.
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

  it('asks again the same day for no page that failed for good, so the dogs after it get their read', async () => {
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

  it("reads a dog's page again once its last read is a day old, while the list still shows the dog (#109)", async () => {
    const store = tempStore()
    store.repo.syncSources(registryEntries)
    // Z900001's first intake note leaves out the white the pound adds later.
    const pages: Record<string, string> = {
      ...DOGS,
      Z900001: dogPage('Z900001', 'My name is Zorbulon.<br>I am a spayed female, brindle Quux Hound mix.'),
    }
    const site = fakeSite([fixture, fixture, without('Z900003')], (id) => pages[id] ?? '')
    let clock = Date.parse('2026-01-10T12:00:00.000Z')
    const deps = {
      repo: store.repo,
      collectors: [maccStrays],
      fetcher: site.fetcher,
      now: () => new Date(clock),
      log: () => {},
    }
    const colours = () => Object.fromEntries(store.repo.listListings().items.map((l) => [l.sourceKey, l.traits.colors]))

    await runSweep(deps)
    expect(site.dogsAsked()).toEqual(ids(1, 3).map(detailUrl))
    expect(colours()).toEqual({ Z900001: ['brindle'], Z900002: ['black', 'tan'], Z900003: [] })

    // The corrected note, and a page that now names no colour.
    pages.Z900001 = detailFixture
    pages.Z900002 = dogPage('Z900002', 'My name is Blorp.<br>I am a neutered male Zorbulon Terrier.')
    // An hour on, no page is asked for again.
    clock += HOUR_MS
    await runSweep(deps)
    expect(site.dogsAsked()).toHaveLength(3)
    expect(colours()).toMatchObject({ Z900001: ['brindle'] })

    // A day after the first read, the dogs still listed have their pages read again, and the one
    // gone from the list does not. The corrected colours replace the first; a page that names none
    // takes nothing away.
    clock += 23 * HOUR_MS
    await runSweep(deps)
    expect(site.dogsAsked().slice(3)).toEqual(ids(1, 2).map(detailUrl))
    expect(colours()).toEqual({ Z900001: ['white', 'brindle'], Z900002: ['black', 'tan'] })
    // A change of colour is an update like any other, so the dogs and lost posts are matched again.
    expect(store.repo.listSweeps()[0]?.counts).toMatchObject({ listingsUpdated: 1, listingsGone: 1 })
  })

  it('reads the pages never read first, then the oldest, at most 20 in one read (#109)', async () => {
    const store = tempStore()
    store.repo.syncSources(registryEntries)
    // The list later shows the newest dogs first.
    const newestFirst = listOfIds(ids(1, 30).reverse())
    const site = fakeSite([listOf(25), listOf(25), newestFirst, newestFirst], (id) =>
      dogPage(id, 'I am a male, red Quux Hound.'),
    )
    let clock = Date.parse('2026-01-10T12:00:00.000Z')
    const deps = {
      repo: store.repo,
      collectors: [maccStrays],
      fetcher: site.fetcher,
      now: () => new Date(clock),
      log: () => {},
    }

    // Z900001 to Z900020 are read first, and Z900021 to Z900025 half an hour later.
    await runSweep(deps)
    clock += 30 * 60_000
    await runSweep(deps)
    expect(site.dogsAsked()).toEqual(ids(1, 25).map(detailUrl))

    // A day after the second read: the five never read, then the fifteen read longest ago, in the
    // list's order; the ones read half an hour later wait, though the list shows them first.
    clock += 24 * HOUR_MS
    await runSweep(deps)
    expect(site.dogsAsked().slice(25)).toEqual([...ids(26, 30).reverse(), ...ids(6, 20).reverse()].map(detailUrl))
    clock += 30 * 60_000
    await runSweep(deps)
    expect(site.dogsAsked().slice(45)).toEqual([...ids(1, 5).reverse(), ...ids(21, 25).reverse()].map(detailUrl))
  })

  it('keeps a verdict given before a page read again changed the dog’s colours (#109)', async () => {
    const store = tempStore()
    store.repo.syncSources(registryEntries)
    const pages: Record<string, string> = {
      ...DOGS,
      Z900001: dogPage('Z900001', 'My name is Zorbulon.<br>I am a spayed female, brindle Quux Hound mix.'),
    }
    const site = fakeSite([fixture, fixture], (id) => pages[id] ?? '')
    let clock = Date.parse('2026-01-10T12:00:00.000Z')
    const deps = {
      repo: store.repo,
      collectors: [maccStrays],
      fetcher: site.fetcher,
      now: () => new Date(clock),
      log: () => {},
    }
    await runSweep(deps)
    const lost = store.repo.upsertListing(
      {
        sourceId: 'macc-lost-reports',
        sourceKey: '9300001',
        url: 'https://lost.example.com/posts/9300001',
        kind: 'lost',
        species: 'dog',
        postedAt: '2026-01-07T12:00:00.000Z',
        town: 'Minneapolis',
        traits: { breeds: ['quux hound'], colors: ['white', 'brindle'] },
        photoUrls: ['https://lost.example.com/photos/9300001.jpg'],
      },
      new Date(clock).toISOString(),
    ).id
    const stray = store.repo.listListings().items.find((l) => l.sourceKey === 'Z900001')?.id ?? -1
    const given = store.repo.giveVerdict(
      lost,
      stray,
      { verdict: 'likely', note: 'Same ears' },
      new Date(clock).toISOString(),
    )
    expect(given.ok).toBe(true)

    pages.Z900001 = detailFixture
    clock += 24 * HOUR_MS
    await runSweep(deps)
    expect(store.repo.getListing(stray)?.traits.colors).toEqual(['white', 'brindle'])
    // The verdict was given on the photos, and a page's words change none of them.
    expect(verdictsOf(store.db)(lost, stray)).toMatchObject({ verdict: 'likely', note: 'Same ears' })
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
      collectors,
      fetcher,
      now: () => new Date(clock),
      log: (l) => lines.push(l),
    })
    expect(asked).toBe(1)
    // Minneapolis's four lists and the eight shelters' own pages (#31) are one site.
    const onTheSite = registryEntries
      .filter((e) => e.access === 'automatic' && new URL(e.url).host === '24petconnect.com')
      .map((e) => e.id)
    expect(onTheSite).toHaveLength(12)
    expect(onTheSite).toEqual(expect.arrayContaining(['macc-strays', 'macc-adoptable', 'crossroads-adoptable']))
    for (const id of onTheSite) {
      expect(store.repo.getSource(id), id).toMatchObject({ status: 'blocked', blockedReason: 'http-429' })
    }
    // A source on another host is left as it was.
    expect(store.repo.getSource('animal-humane-society')?.status).toBe('active')
    expect(store.repo.listSweeps()[0]?.errors).toEqual([{ sourceId: 'macc-strays', code: 'blocked-http-429' }])
    expect(lines.filter((l) => l.includes('blocked with=macc-strays'))).toHaveLength(onTheSite.length - 1)
  })
})

describe('the adoptable list beside the stray list in the sweep (#102)', () => {
  /** A made-up adoptable card: its number, its photo and the words of its state. */
  const card = (id: string, photo: string, state: string) =>
    `<div class="gridResult" tabindex="0" id="Result_${id}" onclick="Details('MACCAdoptablePets', 'ZZPL', '${id}')">` +
    `<img src="${photo}" alt="Image_${id}" />` +
    '<span class="text_Animaltype results">Dog</span><span class="text_Breed results">Quux Hound</span>' +
    `<span class="text_Adoptionstatus results">${state}</span></div>`
  const page = (from: number, to: number, of: number, cards: string[]) =>
    `<html><body><h3 id="AnimalCountHeader">Animals: ${from} - ${to} of ${of}</h3>${cards.join('')}</body></html>`
  const both = card('Z900001', '/image/300000001', 'Pre-adoption pending until the stray hold ends')
  const alone = card('Z900009', '/image/300000009', 'Available for adoption')
  const held = card('Z900010', '/image/300000010', 'Available for adoption, on stray hold')
  // The stray list with the site's stand-in on two dogs: one picture on two cards is no dog's photo.
  const strays = fixture.replace('/image/100000001', '/image/100000999').replace('/image/100000002', '/image/100000999')

  function setup(lists: string[]) {
    const store = tempStore()
    store.repo.syncSources(registryEntries)
    const site = fakeSite(lists)
    let clock = Date.parse('2026-01-10T12:00:00.000Z')
    const deps = {
      repo: store.repo,
      collectors: [maccStrays, maccAdoptable],
      fetcher: site.fetcher,
      now: () => new Date(clock),
      log: () => {},
    }
    const listing = (key: string) =>
      store.repo.listListings({ includeGone: true }).items.find((l) => l.sourceKey === key)
    return { store, site, deps, listing, later: () => (clock += 30 * 60_000) }
  }

  it('reads every page, and a dog on both lists is one listing with the real photo and the line', async () => {
    const t = setup([strays, page(1, 2, 3, [both, alone]), page(3, 3, 3, [held])])
    await runSweep(t.deps)
    expect(t.site.asked).toContain('https://24petconnect.com/MACCAdoptablePets?index=2&at=DOG')
    expect(t.store.repo.listListings({ includeGone: true }).items).toHaveLength(5)
    expect(t.listing('Z900001')).toMatchObject({
      sourceId: 'macc-strays',
      kind: 'shelter-stray',
      photoUrls: ['https://24petconnect.com/image/300000001'],
      adoptable: { since: '2026-01-10T12:00:00.000Z', pending: true },
    })
    expect(t.listing('Z900002')?.photoUrls).toEqual([])
    expect(t.listing('Z900009')).toMatchObject({ sourceId: 'macc-adoptable', kind: 'unknown' })
    expect(t.listing('Z900010')).toMatchObject({ sourceId: 'macc-adoptable', kind: 'shelter-stray' })
    expect(t.listing('Z900010')?.adoptable?.pending).toBe(false)
  })

  it('never marks gone, on a full read of one list, a dog the other list still shows', async () => {
    const t = setup([
      strays,
      page(1, 3, 3, [both, alone, held]),
      without('Z900001'),
      page(1, 3, 3, [both, alone, held]),
      fixture,
      page(1, 2, 2, [alone, held]),
    ])
    await runSweep(t.deps)
    t.later()
    await runSweep(t.deps)
    // The stray list no longer shows it, and the adoptable list still does.
    expect(t.listing('Z900001')?.goneAt).toBeNull()
    t.later()
    await runSweep(t.deps)
    // The adoptable list no longer shows it, and the stray list does again: it stays, without the line.
    expect(t.listing('Z900001')).toMatchObject({ goneAt: null, adoptable: null })
  })
})
