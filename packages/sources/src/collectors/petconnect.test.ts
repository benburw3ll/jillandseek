import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { findTown, ListingCandidate } from '@jillandseek/core'
import { describe, expect, it } from 'vitest'
import type { FetchedPage, Fetcher } from '../fetcher/fetcher.ts'
import { checkRegistry, collectorIds, registryEntries } from '../index.ts'
import { MACC_FOUND_URL, MACC_LOST_URL, maccFound, maccLost } from './macc-reports.ts'
import { MACC_STRAYS_URL, maccStrays } from './macc-strays.ts'
import {
  fetchPetConnectPages,
  isFullPetConnectRead,
  PET_CONNECT_DETAIL_HOLDS,
  parsePetConnectColors,
  petConnectListUrl,
  saysEmptyPetConnectList,
} from './petconnect.ts'

// Every page here is made up, in the list pages' markup shape: invented animals, ids and places.

const fixture = (name: string) => readFileSync(join(import.meta.dirname, 'fixtures', `${name}.html.txt`), 'utf8')
const page = (url: string, body: string): FetchedPage => ({ url, status: 200, contentType: 'text/html', body })

/** A made-up list page: the cards numbered `from` to `to` of a list of `of`. */
function listPage(from: number, to: number, of: number): string {
  const cards: string[] = []
  for (let n = from; n >= 1 && n <= to; n++) {
    const id = `Z${900000 + n}`
    cards.push(
      `<div class="gridResult" tabindex="0" id="Result_${id}" onclick="Details('MACCStrayPets', 'ZZPL', '${id}')">` +
        '<span class="text_Animaltype results">Dog</span></div>',
    )
  }
  return `<html><body><h3 id="AnimalCountHeader">Animals: ${from} - ${to} of ${of}</h3>${cards.join('')}</body></html>`
}

/** A fake fetcher that answers each address from a table and keeps the addresses it was asked for. */
function fakeFetcher(bodies: Record<string, string>): Fetcher & { asked: string[] } {
  const asked: string[] = []
  return {
    asked,
    get: async (url) => {
      asked.push(url)
      return page(url, bodies[url] ?? '<html>changed</html>')
    },
  }
}

const READ_AT = '2026-01-20T18:00:00.000Z'
const minneapolis = findTown('Minneapolis')

describe('a 24PetConnect list', () => {
  it('is read page after page until its count line says the last dog was shown', async () => {
    const second = petConnectListUrl('MACCStrayPets', 30)
    expect(second).toBe('https://24petconnect.com/MACCStrayPets?index=30&at=DOG')
    const fetcher = fakeFetcher({ [MACC_STRAYS_URL]: listPage(1, 30, 34), [second]: listPage(31, 34, 34) })
    const pages = await maccStrays.fetchPages(fetcher)
    expect(fetcher.asked).toEqual([MACC_STRAYS_URL, second])
    expect(isFullPetConnectRead(pages)).toBe(true)
    const keys = pages.flatMap((p) => maccStrays.parse(p, READ_AT)).map((l) => l.sourceKey)
    expect(new Set(keys).size).toBe(34)
    expect(keys[33]).toBe('Z900034')
  })

  it('is not a full read when a page is missing, repeats or disagrees about the total', async () => {
    // The first page alone, as the collector read the list before it followed the pages.
    expect(isFullPetConnectRead([page(MACC_STRAYS_URL, listPage(1, 30, 34))])).toBe(false)
    // A second address that answers with the first page again: the read stops and is not full.
    const second = petConnectListUrl('MACCStrayPets', 30)
    const stuck = fakeFetcher({ [MACC_STRAYS_URL]: listPage(1, 30, 34), [second]: listPage(1, 30, 34) })
    const pages = await fetchPetConnectPages(stuck, 'MACCStrayPets')
    expect(stuck.asked).toHaveLength(2)
    expect(pages).toHaveLength(1)
    expect(isFullPetConnectRead(pages)).toBe(false)
    // The list changed between the two pages.
    expect(isFullPetConnectRead([page(MACC_STRAYS_URL, listPage(1, 30, 34)), page(second, listPage(31, 33, 33))])).toBe(
      false,
    )
  })

  it('never asks for more than ten pages of one list', async () => {
    const bodies: Record<string, string> = { [MACC_STRAYS_URL]: listPage(1, 30, 900) }
    for (let from = 31; from <= 900; from += 30) {
      bodies[petConnectListUrl('MACCStrayPets', from - 1)] = listPage(from, from + 29, 900)
    }
    const fetcher = fakeFetcher(bodies)
    const pages = await fetchPetConnectPages(fetcher, 'MACCStrayPets')
    expect(fetcher.asked).toHaveLength(10)
    expect(isFullPetConnectRead(pages)).toBe(false)
  })

  it('says it is empty only when its count line reads 0 - 0 of 0 over no cards', () => {
    const empty = [page(MACC_LOST_URL, listPage(0, 0, 0))]
    expect(isFullPetConnectRead(empty)).toBe(true)
    expect(saysEmptyPetConnectList(empty)).toBe(true)
    expect(maccLost.saysEmpty?.(empty)).toBe(true)
    expect(saysEmptyPetConnectList([page(MACC_LOST_URL, '<html>changed</html>')])).toBe(false)
    expect(saysEmptyPetConnectList([page(MACC_LOST_URL, fixture('macc-lost'))])).toBe(false)
    const cardsUnderZero = listPage(1, 2, 2).replace('1 - 2 of 2', '0 - 0 of 0')
    expect(saysEmptyPetConnectList([page(MACC_LOST_URL, cardsUnderZero)])).toBe(false)
  })
})

describe("a stray's own page", () => {
  const detail = fixture('macc-stray-detail')
  const DESCRIPTION = 'My name is Zorbulon.<br>I am a spayed female, white and brindle Quux Hound mix.'
  const saying = (description: string) => detail.replace(DESCRIPTION, description)

  it('gives the colour words between the sex and the breed the card gave, as posted and lower-cased', () => {
    expect(parsePetConnectColors(detail, ['quux hound', 'mix'])).toEqual(['white', 'brindle'])
    expect(parsePetConnectColors(saying('I am a neutered male, Black/Tan, White Quux Hound.'), ['quux hound'])).toEqual(
      ['black', 'tan', 'white'],
    )
    // The page is content with a form's captcha beside it: the fetcher is told what to look for.
    expect(detail.search(PET_CONNECT_DETAIL_HOLDS)).toBeGreaterThan(-1)
  })

  it.each([
    [
      'there is no comma after the sex',
      saying('My name is Blorp.<br>I am a male white Quux Hound mix.'),
      ['quux hound'],
    ],
    ['the card’s breed is not in the sentence', detail, ['zorbulon terrier']],
    ['the card gave no breed', detail, []],
    ['the sentence names no colour', saying('I am a male, Quux Hound mix.'), ['quux hound']],
    ['the sentence leaves the sex out', saying('I am a black, white Quux Hound mix.'), ['quux hound']],
    ['the page has no description', detail.replace(/text_Description/g, 'text_Other'), ['quux hound']],
  ])('gives no colour when %s', (_name, body, breeds) => {
    expect(parsePetConnectColors(body, breeds)).toEqual([])
  })

  it('is read only for a stray list, at its own address, with what its content looks like', async () => {
    expect(maccFound.readDetail).toBeUndefined()
    expect(maccLost.readDetail).toBeUndefined()
    const url = 'https://24petconnect.com/MACCStrayPets/Details/ZZPL/Z900001'
    const asked: { url: string; holds: RegExp | undefined }[] = []
    const fetcher: Fetcher = {
      get: async (u, options) => {
        asked.push({ url: u, holds: options?.holds })
        return page(u, detail)
      },
    }
    const [listing] = maccStrays.parse(page(MACC_STRAYS_URL, fixture('macc-strays')), READ_AT)
    const candidate = ListingCandidate.parse(listing)
    expect(await maccStrays.readDetail?.(fetcher, candidate)).toEqual({ colors: ['white', 'brindle'] })
    expect(asked).toEqual([{ url, holds: PET_CONNECT_DETAIL_HOLDS }])
    // A listing whose address is not a dog's page asks for nothing.
    expect(await maccStrays.readDetail?.(fetcher, { ...candidate, url: MACC_STRAYS_URL })).toBeNull()
    expect(asked).toHaveLength(1)
  })
})

describe('the macc-found-by-residents collector', () => {
  const found = page(MACC_FOUND_URL, fixture('macc-found'))

  it('turns the synthetic fixture into found listings, dated back from the day of the read', () => {
    const listings = maccFound.parse(found, READ_AT).map((l) => ListingCandidate.parse(l))
    expect(listings).toHaveLength(2)
    // A report with a street corner and no town: the list's county, and never a point.
    expect(listings[0]).toMatchObject({
      sourceId: 'macc-found-by-residents',
      sourceKey: '9100001',
      url: 'https://24petconnect.com/MACCFoundPets/Details/ZZFND1/9100001',
      kind: 'found',
      species: 'dog',
      postedAt: '2026-01-09T12:00:00.000Z',
      placeText: 'Quux Avenue and Blorp Street',
      town: null,
      county: 'Hennepin',
      lat: minneapolis?.lat,
      lon: minneapolis?.lon,
      placePrecision: 'county',
      traits: {
        breeds: ['quux hound - short coated'],
        colors: ['brown'],
        size: 'unknown',
        sex: 'male',
        age: 'unknown',
      },
      photoUrls: ['https://24petconnect.com/image/200000001'],
      contact: null,
    })
    // A report that names the town is put in it.
    expect(listings[1]).toMatchObject({
      sourceKey: '9100002',
      postedAt: '2026-01-18T12:00:00.000Z',
      town: 'Minneapolis',
      county: 'Hennepin',
      lat: minneapolis?.lat,
      lon: minneapolis?.lon,
      placePrecision: 'town',
      traits: { breeds: ['zorbulon terrier'], colors: ['black', 'white'], sex: 'female' },
    })
    expect(isFullPetConnectRead([found])).toBe(true)
  })

  it("counts the days back from Minnesota's day, not UTC's", () => {
    // 03:00 UTC on the 20th is still the 19th in Minnesota.
    const [first] = maccFound.parse(found, '2026-01-20T03:00:00.000Z')
    expect(first?.postedAt).toBe('2026-01-08T12:00:00.000Z')
    expect(maccFound.parse(found, 'not a time')[0]?.postedAt).toBeNull()
  })
})

describe('the macc-lost-reports collector', () => {
  it('turns the synthetic fixture into lost posts', () => {
    const lost = page(MACC_LOST_URL, fixture('macc-lost'))
    const listings = maccLost.parse(lost, READ_AT).map((l) => ListingCandidate.parse(l))
    expect(listings).toHaveLength(2)
    expect(listings[0]).toMatchObject({
      sourceId: 'macc-lost-reports',
      sourceKey: '9200001',
      url: 'https://24petconnect.com/MACCLostPets/Details/ZZLST1/9200001',
      kind: 'lost',
      species: 'dog',
      postedAt: '2026-01-17T12:00:00.000Z',
      placeText: '300 Block Quux St, Minneapolis, Mn 55400',
      town: 'Minneapolis',
      placePrecision: 'town',
      traits: { breeds: ['quux hound', 'mix'], colors: ['tan'], sex: 'male' },
    })
    expect(listings[1]).toMatchObject({
      sourceKey: '9200002',
      postedAt: null,
      placeText: 'Blorp Park',
      town: null,
      county: 'Hennepin',
      placePrecision: 'county',
      traits: { breeds: [], colors: [], sex: 'female' },
      photoUrls: [],
    })
    expect(isFullPetConnectRead([lost])).toBe(true)
  })
})

describe('the three Minneapolis lists', () => {
  it('are registered with checked, automatic registry entries, each read at most every 30 minutes', () => {
    for (const collector of [maccStrays, maccFound, maccLost]) {
      expect(collectorIds).toContain(collector.id)
      expect(collector.minIntervalMinutes).toBeGreaterThanOrEqual(30)
      const entry = registryEntries.find((e) => e.id === collector.sourceId)
      expect(entry).toMatchObject({ access: 'automatic', collector: collector.id, checkedOn: '2026-12-11' })
      expect(entry?.checkNote).toMatch(/robots/)
      expect(entry?.checkNote).toMatch(/terms/)
      expect(new URL(entry?.url ?? '').host).toBe('24petconnect.com')
    }
    expect(registryEntries.find((e) => e.id === 'macc-lost-reports')?.listingKinds).toEqual(['lost'])
    expect(checkRegistry(registryEntries, collectorIds)).toEqual([])
  })
})
