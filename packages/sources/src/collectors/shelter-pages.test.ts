import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { findTown, ListingCandidate } from '@jillandseek/core'
import { describe, expect, it } from 'vitest'
import type { FetchedPage, Fetcher } from '../fetcher/fetcher.ts'
import { checkRegistry, collectorIds, collectors, registryEntries } from '../index.ts'
import { CHECKED_ON_20261219, petConnectNotes20261219 } from '../registry/checked-2026-12-19.ts'
import { isFullPetConnectRead } from './petconnect.ts'
import { SHELTER_PAGE_MINUTES, SHELTER_PAGE_URLS, shelterPages } from './shelter-pages.ts'

// The page here is made up, in the markup shape of a shelter's own page: invented animals, numbers
// and shelter. The shelter codes in the addresses are the registry's, which are facts about the site.

const body = readFileSync(join(import.meta.dirname, 'fixtures', 'shelter-page.html.txt'), 'utf8')
const page = (url: string, html = body): FetchedPage => ({ url, status: 200, contentType: 'text/html', body: html })

const READ_AT = '2026-01-20T18:00:00.000Z'
const [crossroads] = shelterPages
if (crossroads === undefined) throw new Error('no shelter page')
const CROSSROADS_URL = 'https://24petconnect.com/PP6083?at=DOG'

describe("a shelter's own page on 24PetConnect (#31)", () => {
  const listings = crossroads.parse(page(CROSSROADS_URL), READ_AT).map((c) => ListingCandidate.parse(c))

  it('gives its dogs, each a stray only when its card says so, and never the cat', () => {
    expect(listings.map((l) => [l.sourceKey, l.kind, l.adoption])).toEqual([
      ['90000001', 'unknown', 'listed'],
      ['90000002', 'shelter-stray', 'listed'],
      ['90000003', 'unknown', 'listed'],
    ])
    expect(isFullPetConnectRead([page(CROSSROADS_URL)])).toBe(true)
  })

  it("puts a dog in its shelter's county, with the day it came in and what its card says", () => {
    const buffalo = findTown('Buffalo')
    expect(buffalo).not.toBeNull()
    expect(listings[0]).toMatchObject({
      sourceId: 'crossroads-adoptable',
      // The dog's own page, as its card names it. It is never asked for.
      url: 'https://24petconnect.com/PP0000/Details/PP0000/90000001',
      species: 'dog',
      postedAt: '2026-01-08T12:00:00.000Z',
      placeText: null,
      town: null,
      county: 'Wright',
      lat: buffalo?.lat,
      lon: buffalo?.lon,
      placePrecision: 'county',
      traits: { breeds: ['quux hound mix'], colors: [], size: 'unknown', sex: 'male', age: 'young' },
      contact: null,
    })
    expect(listings[1]?.traits).toMatchObject({ sex: 'female', age: 'puppy' })
    expect(listings[2]?.traits).toMatchObject({ breeds: ['zorbulon terrier and quux hound'], age: 'senior' })
  })

  it('keeps no breed where the shelter gave none', () => {
    expect(body).toContain('Breed information is not provided by this shelter mix')
    expect(listings[1]?.traits.breeds).toEqual([])
  })

  it('keeps no photo address: not one on petango.com, and not the stand-in', () => {
    expect(body).toContain('https://g.petango.com/photos/')
    expect(listings.map((l) => l.photoUrls)).toEqual([[], [], []])
    expect(JSON.stringify(listings)).not.toContain('petango')
  })

  it("is read page after page at its shelter's code, and no dog's own page", async () => {
    const next = 'https://24petconnect.com/PP6083?index=30&at=DOG'
    const counted = (line: string) => body.replace('Animals: 1 - 4 of 4', `Animals: ${line}`)
    const asked: string[] = []
    const fetcher: Fetcher = {
      get: async (url) => {
        asked.push(url)
        return page(url, counted(url === next ? '31 - 34 of 34' : '1 - 30 of 34'))
      },
    }
    await crossroads.fetchPages(fetcher)
    expect(asked).toEqual([CROSSROADS_URL, next])
    for (const collector of shelterPages) expect(collector.readDetail, collector.id).toBeUndefined()
  })

  it('says it is empty when its count line does, so a shelter with no dog loses its listings', () => {
    const empty = [page(CROSSROADS_URL, '<h3 id="AnimalCountHeader">Animals: 0 - 0 of 0</h3>')]
    expect(crossroads.saysEmpty?.(empty)).toBe(true)
    expect(crossroads.saysEmpty?.([page(CROSSROADS_URL)])).toBe(false)
  })
})

describe('the eight shelter pages', () => {
  it('are collectors of their own, read once an hour, each alone with its animals', () => {
    expect(shelterPages).toHaveLength(8)
    expect(SHELTER_PAGE_MINUTES).toBe(60)
    for (const collector of shelterPages) {
      expect(collectors, collector.id).toContain(collector)
      expect(collector.minIntervalMinutes, collector.id).toBe(60)
      expect(collector, collector.id).toMatchObject({ sourceId: collector.id, adoptableList: true })
      expect(collector.sameAnimalsAs, collector.id).toBeUndefined()
    }
  })

  it('each put a dog at a town the tables know, at county precision', () => {
    for (const collector of shelterPages) {
      const url = SHELTER_PAGE_URLS[collector.id] ?? ''
      const [dog] = collector.parse(page(url), READ_AT).map((c) => ListingCandidate.parse(c))
      expect(dog?.placePrecision, collector.id).toBe('county')
      expect(typeof dog?.lat, collector.id).toBe('number')
      expect(dog?.county, collector.id).toBeTruthy()
      expect(dog?.town, collector.id).toBeNull()
    }
  })

  it('each have a checked, automatic registry entry at the address the collector reads', () => {
    for (const collector of shelterPages) {
      const entry = registryEntries.find((e) => e.id === collector.sourceId)
      expect(entry, collector.id).toMatchObject({
        access: 'automatic',
        collector: collector.id,
        checkedOn: CHECKED_ON_20261219,
        url: SHELTER_PAGE_URLS[collector.id],
        listingKinds: ['shelter-stray', 'unknown'],
      })
      expect(entry?.url, collector.id).toMatch(/^https:\/\/24petconnect\.com\/PP\d+\?at=DOG$/)
      expect(entry?.checkNote, collector.id).toMatch(/robots/)
      expect(entry?.checkNote, collector.id).toMatch(/terms/)
      expect(entry?.checkNote, collector.id).toMatch(/petango\.com/)
    }
    expect(new Set(Object.values(SHELTER_PAGE_URLS)).size).toBe(8)
    expect(checkRegistry(registryEntries, collectorIds)).toEqual([])
  })

  it('leave a line on the entries the registry already held, and read none of those sites', () => {
    for (const [id, note] of Object.entries(petConnectNotes20261219)) {
      const entry = registryEntries.find((e) => e.id === id)
      expect(entry?.notes, id).toContain(note)
      expect(entry?.access, id).not.toBe('automatic')
    }
    // Animal Humane Society's pages there wait on the owner, and are read by nothing.
    expect(Object.values(SHELTER_PAGE_URLS).join(' ')).not.toMatch(/PP14(?:59|60|62)\b|PP179\b/)
  })
})
