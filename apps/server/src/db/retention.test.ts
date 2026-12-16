import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ListingCandidateInput, SavedPostInput } from '@jillandseek/core'
import { registryEntries } from '@jillandseek/sources'
import { afterEach, describe, expect, it } from 'vitest'
import { openStore, type Store } from './store.ts'
import { verdictsOf } from './verdicts.ts'

// One dog held twice, through the paths that delete one of its listings or keep it: the move from
// the adoptable list to the stray list (#102), a saved post folded into a list's listing (#101)
// and the prune. Every post, note, link and photo here is made up.

const homes: string[] = []
const stores: Store[] = []
afterEach(() => {
  for (const s of stores.splice(0)) s.close()
  for (const h of homes.splice(0)) rmSync(h, { recursive: true, force: true })
})

const at = (day: number) => new Date(Date.UTC(2026, 0, day, 12)).toISOString()

function open(): Store {
  const home = mkdtempSync(join(tmpdir(), 'jill-retention-'))
  homes.push(home)
  const store = openStore({
    home,
    retention: { keepGoneDays: 90, keepFoundDays: 30 },
    now: () => new Date(at(1)),
    log: () => {},
  })
  stores.push(store)
  store.repo.syncSources(registryEntries)
  return store
}

const listing = (sourceId: string, key: string, extra: Partial<ListingCandidateInput>): ListingCandidateInput => ({
  sourceId,
  sourceKey: key,
  url: `https://list.example.com/${sourceId}/${key}`,
  kind: 'found',
  species: 'dog',
  postedAt: at(5),
  town: 'Minneapolis',
  traits: { breeds: ['quux hound'], colors: ['white'] },
  ...extra,
})

const LOST_LINK = 'https://board.example.com/posts/4401'
const LOST_PHOTO = 'https://board.example.com/photos/4401.jpg'
const lostPost: SavedPostInput = {
  site: 'Example board',
  link: LOST_LINK,
  kind: 'lost',
  town: 'Minneapolis',
  breed: 'Quux Hound',
  color: 'white',
  extra: 'Wears a blue collar',
  photoUrl: LOST_PHOTO,
}
const noPrint = { imageHash: null, outcome: 'failed' as const, print: null, model: null }
const printedListings = (s: Store) =>
  (s.db.prepare('SELECT listing_id FROM photo_prints ORDER BY listing_id').all() as { listing_id: number }[]).map(
    (r) => r.listing_id,
  )

/** A lost post saved by a look, a found dog it was judged against, and the same post as a list then read it. */
function heldTwice() {
  const s = open()
  const [saved] = s.repo.savePosts([lostPost], at(6))
  const copy = saved?.id ?? -1
  const found = s.repo.upsertListing(listing('macc-found-by-residents', 'F-1', { photoUrls: [] }), at(6)).id
  expect(s.repo.giveVerdict(copy, found, { verdict: 'likely', note: 'Same ears' }, at(7)).ok).toBe(true)
  s.repo.saveListingPrint(copy, 'given', noPrint, at(7))
  s.repo.recordRead(
    'macc-lost-reports',
    [listing('macc-lost-reports', '9300001', { url: LOST_LINK, kind: 'lost', photoUrls: [LOST_PHOTO] })],
    false,
    at(8),
  )
  const swept = s.repo.listListings().items.find((l) => l.sourceId === 'macc-lost-reports')?.id ?? -1
  return { s, copy, found, swept }
}

describe('a dog held twice keeps what someone saw', () => {
  it('moves a verdict, a print and the words of a dog the adoptable list held alone to the stray list’s listing', () => {
    const s = open()
    const photo = 'https://24petconnect.example.com/image/300000009'
    s.repo.recordRead(
      'macc-adoptable',
      [listing('macc-adoptable', 'Z900009', { kind: 'unknown', photoUrls: [photo] })],
      true,
      at(6),
      { sameAnimalsAs: 'macc-strays', adoptableList: true },
    )
    const alone = s.repo.listListings().items[0]
    if (alone === undefined) throw new Error('the adoptable listing')
    // A look saved the adoptable page as a post: its words went into that listing.
    s.repo.savePosts([{ site: 'Example board', link: alone.url, kind: 'found', extra: 'Wears a blue collar' }], at(6))
    const lost = s.repo.upsertListing(
      listing('macc-lost-reports', 'L-1', { kind: 'lost', photoUrls: [LOST_PHOTO] }),
      at(6),
    ).id
    expect(s.repo.giveVerdict(lost, alone.id, { verdict: 'maybe', note: 'Same ears' }, at(7)).ok).toBe(true)
    s.repo.saveListingPrint(alone.id, 'sweep', noPrint, at(7))

    // The stray list now shows the dog, with no photo of its own: one dog, the stray list's listing.
    s.repo.recordRead(
      'macc-strays',
      [listing('macc-strays', 'Z900009', { kind: 'shelter-stray', photoUrls: [] })],
      true,
      at(8),
      { sameAnimalsAs: 'macc-adoptable' },
    )
    const held = s.repo.listListings().items
    expect(held.map((l) => l.sourceId).sort()).toEqual(['macc-lost-reports', 'macc-strays'])
    const stray = held.find((l) => l.sourceId === 'macc-strays')
    expect(stray?.photoUrls).toEqual([photo])
    expect(stray?.text).toContain('Wears a blue collar')
    expect(verdictsOf(s.db)(lost, stray?.id ?? -1)).toMatchObject({ verdict: 'maybe', note: 'Same ears' })
    expect(printedListings(s)).toEqual([stray?.id])
  })

  it('moves the verdict and the print of a saved post folded into the listing a list read at its link', () => {
    const { s, copy, found, swept } = heldTwice()
    s.repo.savePosts([lostPost], at(9))
    expect(s.repo.getListing(copy)).toBeNull()
    expect(verdictsOf(s.db)(swept, found)).toMatchObject({ verdict: 'likely', note: 'Same ears' })
    expect(printedListings(s)).toEqual([swept])
  })

  it('keeps the verdict when the prune takes the saved post and the list still holds the dog', () => {
    const { s, copy, found, swept } = heldTwice()
    expect(s.repo.pruneExpired(at(97)).listings).toBe(1)
    expect(s.repo.getListing(copy)).toBeNull()
    expect(verdictsOf(s.db)(swept, found)).toMatchObject({ verdict: 'likely' })
    expect(printedListings(s)).toEqual([swept])
  })

  it('keeps a listing gone from its list while a post saved into it is within the line', () => {
    const s = open()
    const read = (day: number, keys: string[]) =>
      s.repo.recordRead(
        'macc-lost-reports',
        keys.map((k) => listing('macc-lost-reports', k, { kind: 'lost', ...(k === '9300001' && { url: LOST_LINK }) })),
        true,
        at(day),
      )
    read(1, ['9300001', '9300002'])
    read(2, ['9300002'])
    s.repo.savePosts([lostPost], at(95))
    const gone = s.repo.listListings({ includeGone: true }).items.find((l) => l.url === LOST_LINK)
    expect(gone?.goneAt).toBe(at(2))

    s.repo.pruneExpired(at(100))
    expect(s.repo.getListing(gone?.id ?? -1)?.text).toContain('Wears a blue collar')
    s.repo.pruneExpired(at(190))
    expect(s.repo.getListing(gone?.id ?? -1)).toBeNull()
  })
})
