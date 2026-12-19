// The source registry, the collectors and their one fetcher.
import type { Collector } from './collector.ts'
import { maccAdoptable } from './collectors/macc-adoptable.ts'
import { maccFound, maccLost } from './collectors/macc-reports.ts'
import { maccStrays } from './collectors/macc-strays.ts'
import { shelterPages } from './collectors/shelter-pages.ts'

export const packageName = '@jillandseek/sources'

export { type Collector, type ListingDetail, MAX_DETAIL_PAGES, MIN_INTERVAL_MINUTES } from './collector.ts'
export { MACC_ADOPTABLE_URL, maccAdoptable } from './collectors/macc-adoptable.ts'
export { MACC_FOUND_URL, MACC_LOST_URL, maccFound, maccLost } from './collectors/macc-reports.ts'
export { isFullMaccRead, MACC_STRAYS_URL, maccStrays, parseMaccStrays } from './collectors/macc-strays.ts'
export {
  fetchPetConnectPages,
  isFullPetConnectRead,
  PET_CONNECT_DETAIL_HOLDS,
  type PetConnectList,
  parsePetConnectColors,
  parsePetConnectList,
  petConnectCollector,
  petConnectListUrl,
  saysEmptyPetConnectList,
} from './collectors/petconnect.ts'
export { SHELTER_PAGE_MINUTES, SHELTER_PAGE_URLS, shelterPages } from './collectors/shelter-pages.ts'
export {
  createFetcher,
  type FetchedImage,
  type FetchedPage,
  type Fetcher,
  type FetcherOptions,
  FetchFailed,
  type GetOptions,
  type ImageFetcher,
  isChallenge,
  REPO_URL,
  type SharedFetcher,
  SourceBlocked,
  userAgent,
} from './fetcher/fetcher.ts'
export { checkRegistry, type RegistryProblem } from './registry/check.ts'
export { registryEntries } from './registry/entries.ts'

/** Every collector Jill and Seek has. */
export const collectors: readonly Collector[] = [maccStrays, maccFound, maccLost, maccAdoptable, ...shelterPages]

/** The ids of the collectors that exist. */
export const collectorIds: readonly string[] = collectors.map((c) => c.id)
