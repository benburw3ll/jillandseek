import { type Age, findTown, type ListingCandidateInput, type Sex, type Size } from '@jillandseek/core'
import { type HTMLElement, parse as parseHtml } from 'node-html-parser'
import type { Collector, ListingDetail } from '../collector.ts'
import { type FetchedPage, type Fetcher, FetchFailed } from '../fetcher/fetcher.ts'

// One reader for 24PetConnect's list pages (#31): a shelter's strays, and the found and lost
// reports the public files with it. Every list has the same grid of cards, 30 to a page, under a
// line that counts them ("Animals: 1 - 30 of 34"); the cards differ only in which fields they
// carry. A list is read whole, page after page, in one read of its source. A stray's card has no
// colour, so a stray list also reads each dog's own page once, for the colour words (#33); a
// report's card gives the colour, and its list never asks for a dog's page. A shelter's adoptable
// list (#102) shows many of its strays again, under the same animal numbers, with a real photo.
// A shelter with no list of its own name still has a page at its shelter code, as in `/PP0000`:
// the dogs it shows for adoption, on the same grid (`shelter-pages.ts`, #31).

const ORIGIN = 'https://24petconnect.com'
const HOST = new URL(ORIGIN).host
const DAY_MS = 24 * 60 * 60 * 1000

/** The most pages one read asks for: 300 animals. A longer list is read in part, and is not a full read. */
const MAX_PAGES = 10

export type PetConnectList = {
  /** The collector's id, which is also its source's id in the registry. */
  id: string
  /** The list's name in its address, as in `/MACCStrayPets`. */
  urlName: string
  /** What the list holds. An adoptable list's dog is a stray only when its card says so. */
  kind: 'shelter-stray' | 'found' | 'lost' | 'adoptable'
  /**
   * The town the list is for, with its county. A card whose place ends in "<town>, Mn" is put in
   * that town. One that names no town is left unplaced on a stray list, and on a list of the
   * public's reports is put in this town's county, at county precision: the list is the town's own,
   * but a report gives a street corner and nothing says which side of the town line it is on.
   */
  home: { town: string; county: string }
  /**
   * The list of the same shelter that names the same animals by the same numbers: a dog both
   * lists show is one listing, the stray list's (#102).
   */
  sameAnimalsAs?: string
  /**
   * For a shelter's own page, whose cards say nothing of where a dog came from: every dog is put in
   * the home town's county, at county precision. The shelter holds it there, and nothing says
   * where in its area it was found.
   */
  heldAtHome?: true
  /** How often the list is read, in minutes, when that is less often than every 30. */
  everyMinutes?: number
}

/** A list page's address. The first page has no index; the next ones start after the cards shown so far. */
export const petConnectListUrl = (urlName: string, index = 0) =>
  `${ORIGIN}/${urlName}?${index > 0 ? `index=${index}&` : ''}at=DOG`

const text = (card: HTMLElement, field: string): string | null => {
  const value = card.querySelector(`.text_${field}`)?.text.replace(/\s+/g, ' ').trim()
  return value ? value : null
}

/** "Female", "Spayed Female", "Neutered Male" → the sex; anything else is unknown. */
function sexOf(value: string | null): Sex {
  const v = (value ?? '').toLowerCase()
  if (/\bfemale\b/.test(v)) return 'female'
  if (/\bmale\b/.test(v)) return 'male'
  return 'unknown'
}

/** "4 months", "2 years" → an age band; anything else is unknown. */
function ageOf(value: string | null): Age {
  const m = /^(\d+)\s*(day|week|month|year)s?/i.exec(value ?? '')
  if (!m) return 'unknown'
  const n = Number(m[1])
  const unit = (m[2] ?? '').toLowerCase()
  const years = unit === 'year' ? n : unit === 'month' ? n / 12 : 0
  if (years < 1) return 'puppy'
  if (years < 3) return 'young'
  if (years < 8) return 'adult'
  return 'senior'
}

/** "53 pounds" → a size band; anything else is unknown. */
function sizeOf(value: string | null): Size {
  const m = /^(\d+(?:\.\d+)?)\s*(pound|lb)/i.exec(value ?? '')
  if (!m) return 'unknown'
  const lb = Number(m[1])
  if (lb < 25) return 'small'
  if (lb <= 60) return 'medium'
  return 'large'
}

/** "2026.01.08" → that day at noon UTC (the page gives a day, not a time). */
function dayOf(value: string | null): string | null {
  const m = /^(\d{4})\.(\d{2})\.(\d{2})$/.exec(value ?? '')
  if (!m) return null
  const moment = new Date(`${m[1]}-${m[2]}-${m[3]}T12:00:00.000Z`)
  return Number.isNaN(moment.getTime()) ? null : moment.toISOString()
}

/**
 * "11" days since the dog was found or lost → that day at noon UTC, counted back from the day
 * the page was read. The site is a Central Time one, so the day of the read is Minnesota's.
 */
function daysBefore(value: string | null, readAt: string): string | null {
  const m = /^(\d{1,4})$/.exec(value ?? '')
  const read = new Date(readAt)
  if (!m || Number.isNaN(read.getTime())) return null
  const day = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Chicago',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(read)
  const noon = Date.parse(`${day}T12:00:00.000Z`)
  return Number.isNaN(noon) ? null : new Date(noon - Number(m[1]) * DAY_MS).toISOString()
}

/** "Quux Hound/Mix" → ["quux hound", "mix"]: the words as posted, lower-cased. */
const words = (value: string | null): string[] =>
  (value ?? '')
    .split('/')
    .map((w) => w.trim().toLowerCase())
    .filter(Boolean)
    .slice(0, 20)

/**
 * What a shelter's page puts where the shelter gave no breed ("Breed information is not provided
 * by this shelter mix"): no breed is known, and the "mix" after it says nothing.
 */
const NO_BREED = /^breed information is not provided\b/

/** A place that ends in a town and "Mn", with or without a comma and a ZIP code: the town's name. */
const ENDS_IN_TOWN = /,\s*([a-z][a-z .'-]*?),?\s+mn(?:\s+\d{5})?$/i

type Place = Pick<ListingCandidateInput, 'town' | 'county' | 'lat' | 'lon' | 'placePrecision'>

function placeOf(place: string | null, list: PetConnectList): Place {
  const named = findTown(ENDS_IN_TOWN.exec(place ?? '')?.[1] ?? '')
  if (named !== null) {
    const home = named.name === findTown(list.home.town)?.name
    return { town: named.name, county: home ? list.home.county : null }
  }
  const shelters = list.kind === 'shelter-stray' || list.kind === 'adoptable'
  if (shelters && list.heldAtHome !== true) return { town: null, county: null }
  const home = findTown(list.home.town)
  if (home === null) return { town: null, county: list.home.county }
  return { town: null, county: list.home.county, lat: home.lat, lon: home.lon, placePrecision: 'county' }
}

/** The line above the cards: "Animals: 1 - 30 of 34". */
function countLine(body: string): { from: number; to: number; of: number } | null {
  const m = /Animals:\s*(\d+)\s*-\s*(\d+)\s*of\s*(\d+)/.exec(body)
  return m ? { from: Number(m[1]), to: Number(m[2]), of: Number(m[3]) } : null
}

const cardsOf = (body: string) => parseHtml(body).querySelectorAll('.gridResult')

/**
 * A photo address that names no photo: the site's stand-in for a dog with none (#102). The stand-in
 * on these lists was seen only as one picture repeated across cards, and its address was not read,
 * so this is a guess at the usual names. A stand-in it misses is still caught when two listings
 * share its address (`recordRead`).
 */
const NO_PICTURE = /no[-_ ]?(?:image|photo|pic(?:ture)?)|placeholder|default[-_ ]?(?:image|photo|pet|animal)/i

/**
 * A card's photo address, when the site itself serves it. A shelter's page shows photos kept on
 * petango.com, whose operator's terms forbid automated reading (the registry says so): the app
 * never asks for one, so its address is not kept either, and the dog has no photo here.
 */
function photoAt(src: string): string | null {
  try {
    const photo = new URL(src, ORIGIN)
    return photo.protocol === 'https:' && photo.host === HOST ? photo.href : null
  } catch {
    return null
  }
}

/**
 * An adoptable list's card, read by the stray list's shape (#102). Two things on it are guesses,
 * since the shape was seen on one evening and not its every wording: that a card saying "stray"
 * anywhere means the dog came in as one (otherwise its kind is unknown, never guessed), and that
 * "pre-adoption pending" says an adopter is waiting (otherwise the dog is only listed).
 */
function adoptableOf(card: HTMLElement): Pick<ListingCandidateInput, 'kind' | 'adoption'> {
  // Each element's words apart: a card's fields can sit side by side with nothing between them.
  const words = card.innerHTML.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ')
  return {
    kind: /\bstray\b/i.test(words) ? 'shelter-stray' : 'unknown',
    adoption: /\bpre-?\s*adoption\b[^.;]{0,20}\bpending\b/i.test(words) ? 'pending' : 'listed',
  }
}

/**
 * The listings on one page of a list. `readAt` is when the page was read: a report's card says
 * how many days ago the dog was found or lost, not the date.
 */
export function parsePetConnectList(page: FetchedPage, list: PetConnectList, readAt: string): ListingCandidateInput[] {
  const out: ListingCandidateInput[] = []
  for (const card of cardsOf(page.body)) {
    const details = /Details\('([A-Za-z0-9]+)',\s*'([A-Za-z0-9]+)',\s*'([A-Za-z0-9]+)'\)/.exec(
      card.getAttribute('onclick') ?? '',
    )
    const key = details?.[3] ?? /^Result_([A-Za-z0-9]+)$/.exec(card.id)?.[1]
    // A card whose animal number can't be read is passed on as a listing the schema refuses: the
    // sweep counts it invalid, and a read with one marks nothing gone.
    if (key === undefined) {
      out.push({ sourceId: list.id, sourceKey: '', url: petConnectListUrl(list.urlName) })
      continue
    }
    // A stray's card names its animal type. A report's card doesn't: its list is asked for dogs only.
    const type = text(card, 'Animaltype')
    if (type !== null && type.toLowerCase() !== 'dog') continue
    const url = details
      ? `${ORIGIN}/${details[1]}/Details/${details[2]}/${details[3]}`
      : petConnectListUrl(list.urlName)
    const src = card.querySelector('img')?.getAttribute('src')
    const photo = src && !NO_PICTURE.test(src) ? photoAt(src) : null
    const place = text(card, 'LocationFound') ?? text(card, 'LocationLost')
    const since = text(card, 'DaysSinceFound') ?? text(card, 'DaysSinceLost')
    out.push({
      sourceId: list.id,
      sourceKey: key,
      url,
      kind: list.kind === 'adoptable' ? 'unknown' : list.kind,
      species: type === null && list.kind === 'shelter-stray' ? 'unknown' : 'dog',
      ...(list.kind === 'adoptable' ? adoptableOf(card) : {}),
      postedAt: dayOf(text(card, 'Broughttotheshelter')) ?? daysBefore(since, readAt),
      placeText: place,
      ...placeOf(place, list),
      traits: {
        breeds: words(text(card, 'Breed')).filter((w) => !NO_BREED.test(w)),
        colors: words(text(card, 'Color')),
        size: sizeOf(text(card, 'Weight')),
        sex: sexOf(text(card, 'Gender')),
        age: ageOf(text(card, 'Age')),
      },
      photoUrls: photo === null ? [] : [photo],
    })
  }
  return out
}

/** Reads a list's pages in order until its count line says the last card was shown. */
export async function fetchPetConnectPages(fetcher: Fetcher, urlName: string): Promise<FetchedPage[]> {
  const pages = [await fetcher.get(petConnectListUrl(urlName))]
  let shown = countLine(pages[0]?.body ?? '')
  while (shown !== null && shown.to < shown.of && pages.length < MAX_PAGES) {
    const page = await fetcher.get(petConnectListUrl(urlName, shown.to))
    const next = countLine(page.body)
    // A page that doesn't move on is not the next page: stop, and the read is not a full one.
    if (next === null || next.to <= shown.to) break
    pages.push(page)
    shown = next
  }
  return pages
}

/**
 * Whether the pages are the whole list: each one's count line follows the one before, the last
 * card shown is the last of the list, and every card carries an id the parser can read (or a
 * changed card would look like a gone dog).
 */
export function isFullPetConnectRead(pages: FetchedPage[]): boolean {
  let next = 1
  let total: number | null = null
  for (const page of pages) {
    const count = countLine(page.body)
    if (count === null || (total !== null && count.of !== total)) return false
    total = count.of
    const cards = cardsOf(page.body)
    if (!cards.every((c) => /^Result_[A-Za-z0-9]+$/.test(c.id))) return false
    if (count.of === 0) return pages.length === 1 && cards.length === 0 && count.from === 0 && count.to === 0
    if (count.from !== next || cards.length !== count.to - count.from + 1) return false
    next = count.to + 1
  }
  return total !== null && next - 1 === total
}

/** Whether the list itself says it holds no animal: one page whose count line reads "0 - 0 of 0". */
export function saysEmptyPetConnectList(pages: FetchedPage[]): boolean {
  return isFullPetConnectRead(pages) && countLine(pages[0]?.body ?? '')?.of === 0
}

/**
 * A dog's page holds its Description field. The page also loads a captcha script for its own
 * contact form, so the fetcher is told what the content looks like: a page without the field, or
 * with a challenge's own words, is still a challenge and blocks the source.
 */
export const PET_CONNECT_DETAIL_HOLDS = /class="[^"]*\btext_Description\b/

/**
 * What the site says for a dog taken off the list between the list's read and the read of its
 * own page (#83): a title or a heading saying the animal is not found or no longer there. The
 * fetcher counts such a page, and a 404 or a 410 without the Description, as gone and not as a
 * challenge, even with the site's captcha script on it; a challenge's own words or headers still
 * block. The site's real answer for a removed dog was not seen when this was written: a page that
 * says it some other way is still taken for a challenge, which is the safe side.
 */
export const PET_CONNECT_DETAIL_GONE =
  /<(title|h[1-6])\b[^>]*>[^<]*\b(?:not found|no longer available|(?:could not|cannot|can't) be found|no longer (?:at|in) (?:the|our) shelter|has been (?:adopted|reclaimed|removed))\b[^<]*<\/\1>/i

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * The colour words on a dog's own page, as posted and lower-cased. The Description reads, in the
 * site's fixed wording, "My name is <name>. I am a <sex words>, <colour words> <breed words>[ mix]."
 * The colour words sit between the comma after the sex and the breed the list card gave
 * (`breeds`, the card's words), joined by "and", "/" or ",". A description that doesn't read that
 * way (no comma after the sex, the card's breed not in it) gives none: the colour stays unknown.
 */
export function parsePetConnectColors(body: string, breeds: readonly string[]): string[] {
  const field = parseHtml(body).querySelector('.text_Description')
  const breed = breeds[0]
  if (field === null || breed === undefined) return []
  const description = parseHtml(field.innerHTML.replace(/<br\s*\/?>/gi, ' '))
    .text.replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
  // Only sex words may stand before the comma: with any words allowed there, a sentence that left
  // the sex out would lose its first colour to that slot.
  const rest =
    /(?:^|\.\s)i am an? (?:(?:spayed|neutered|intact|unaltered|altered) )?(?:male|female|unknown)[^,.]*,(.+?)\.?$/
      .exec(description)?.[1]
      ?.trim()
  if (rest === undefined) return []
  const at = new RegExp(`(?:^|\\s)${escapeRegExp(breed)}(?=$|[\\s/,])`).exec(rest)
  const colours = at === null ? '' : rest.slice(0, at.index).trim()
  if (!/^[a-z][a-z /,&'-]*$/.test(colours)) return []
  const found = colours
    .split(/\s+and\s+|[/,&]/)
    .map((w) => w.trim())
    .filter(Boolean)
  return found.some((w) => w.length > 60) ? [] : found.slice(0, 20)
}

/**
 * Reads one stray's own page for its colour words. A listing whose address isn't a dog's page has
 * none to read. A dog whose page is gone (#83) counts as read, with nothing found: it is not a
 * failure of the read, and it never blocks the site.
 */
async function readPetConnectDetail(
  fetcher: Fetcher,
  listing: { url: string; traits: { breeds: string[] } },
): Promise<ListingDetail | null> {
  if (!listing.url.startsWith(`${ORIGIN}/`) || !listing.url.includes('/Details/')) return null
  try {
    const page = await fetcher.get(listing.url, { holds: PET_CONNECT_DETAIL_HOLDS, gone: PET_CONNECT_DETAIL_GONE })
    return { colors: parsePetConnectColors(page.body, listing.traits.breeds) }
  } catch (error) {
    if (error instanceof FetchFailed && error.code === 'gone') return { colors: [] }
    throw error
  }
}

/**
 * The collector for one 24PetConnect list. Only a stray list reads its dogs' own pages; an
 * adoptable list is one read of its pages, no more.
 */
export function petConnectCollector(list: PetConnectList): Collector {
  return {
    id: list.id,
    sourceId: list.id,
    minIntervalMinutes: Math.max(30, list.everyMinutes ?? 30),
    fetchPages: (fetcher) => fetchPetConnectPages(fetcher, list.urlName),
    parse: (page, readAt) => parsePetConnectList(page, list, readAt),
    isFullRead: isFullPetConnectRead,
    saysEmpty: saysEmptyPetConnectList,
    ...(list.kind === 'shelter-stray' ? { readDetail: readPetConnectDetail } : {}),
    ...(list.sameAnimalsAs !== undefined ? { sameAnimalsAs: list.sameAnimalsAs } : {}),
    ...(list.kind === 'adoptable' ? { adoptableList: true } : {}),
  }
}
