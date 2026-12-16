import type { ListingCandidate, ListingCandidateInput } from '@jillandseek/core'
import type { FetchedPage, Fetcher } from './fetcher/fetcher.ts'

/** What a listing's own page gave that its list card left out (#33): the colour words, as posted. */
export type ListingDetail = { colors: string[] }

/**
 * The code that reads one automatic source (ADR-0002). `fetchPages` reads through the one shared
 * fetcher only; `parse` is pure, so tests run it on fixtures.
 */
export type Collector = {
  id: string
  sourceId: string
  /** At least 30: the sweep never reads a source more often than every 30 minutes. */
  minIntervalMinutes: number
  fetchPages(fetcher: Fetcher): Promise<FetchedPage[]>
  /** `readAt` is when the page was read, for a page that dates a post by how long ago it was. */
  parse(page: FetchedPage, readAt: string): ListingCandidateInput[]
  /**
   * Whether the pages are the source's whole list, so a listing missing from them is gone.
   * Without it, every read that finishes counts as full.
   */
  isFullRead?(pages: FetchedPage[]): boolean
  /**
   * Whether the pages say, in their own words, that the list holds nothing. Only then does a
   * read with no listing mark the source's listings gone: a broken page also shows none.
   */
  saysEmpty?(pages: FetchedPage[]): boolean
  /**
   * For a list whose cards leave out what each listing's own page shows: reads that page for one
   * listing, through the fetcher, and says what it found. `null` means the listing has no such
   * page, and nothing was asked for. A failed read throws, as a list page's does. The sweep
   * decides which listings and how many (one page per listing, ever, and at most
   * `MAX_DETAIL_PAGES` in one read), so `isFullRead` and `saysEmpty` never see a detail page.
   */
  readDetail?(fetcher: Fetcher, listing: ListingCandidate): Promise<ListingDetail | null>
  /**
   * The source whose listings name the same animals under the same keys: a shelter's stray list
   * and its adoptable list (#102). A dog both show is one listing, the stray list's, and a full
   * read of one never marks gone a dog the other still shows.
   */
  sameAnimalsAs?: string
  /** For a shelter's adoptable list: each dog it shows says so on its one listing. */
  adoptableList?: boolean
}

/** The floor on every collector's interval (ADR-0002 point 3). */
export const MIN_INTERVAL_MINUTES = 30

/** The most detail pages one read of a source asks for, after its list pages. The rest wait for the next read. */
export const MAX_DETAIL_PAGES = 20
