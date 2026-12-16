import type { ListingCandidateInput } from '@jillandseek/core'
import type { Collector } from '../collector.ts'
import type { FetchedPage } from '../fetcher/fetcher.ts'
import {
  isFullPetConnectRead,
  type PetConnectList,
  parsePetConnectList,
  petConnectCollector,
  petConnectListUrl,
} from './petconnect.ts'

// Minneapolis Animal Care and Control's stray dogs, as listed on 24PetConnect (#14). It reads
// every page of the list (30 dogs to a page). Colour is not on the list, so each dog's own page is
// read for its colour words (#33), and read again once a day while the list still shows the dog
// (#109), at most 20 in one read. Robots and terms are recorded in the registry entry `macc-strays`.

const LIST: PetConnectList = {
  id: 'macc-strays',
  urlName: 'MACCStrayPets',
  kind: 'shelter-stray',
  home: { town: 'Minneapolis', county: 'Hennepin' },
  // The adoptable list shows many of these dogs again, under the same numbers (#102).
  sameAnimalsAs: 'macc-adoptable',
}

export const MACC_STRAYS_URL = petConnectListUrl(LIST.urlName)

/** The strays on one page of the list. A stray's card gives its intake date, so no clock is needed. */
export function parseMaccStrays(page: FetchedPage): ListingCandidateInput[] {
  return parsePetConnectList(page, LIST, '')
}

/** "Animals: 1 - 30 of 34" and "31 - 34 of 34", with every card present: the pages are the whole list. */
export const isFullMaccRead = isFullPetConnectRead

export const maccStrays: Collector = petConnectCollector(LIST)
