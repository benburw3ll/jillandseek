import type { Collector } from '../collector.ts'
import { type PetConnectList, petConnectCollector, petConnectListUrl } from './petconnect.ts'

// The two lists of the public's own reports that Minneapolis Animal Care and Control shows on
// 24PetConnect, beside its strays (#31): dogs residents found and are holding at home, and dogs
// their owners reported lost. Each is its own source, read through the same list reader as the
// strays. A report's card gives a colour and how many days ago the dog was found or lost; it has
// no weight, age or intake date. Robots and terms are recorded in the registry entries.

const HOME = { town: 'Minneapolis', county: 'Hennepin' }

const FOUND: PetConnectList = { id: 'macc-found-by-residents', urlName: 'MACCFoundPets', kind: 'found', home: HOME }

/**
 * The lost reports are the first source of lost posts (ADR-0008). The list held no dog on the day
 * it was checked, so its card is read by the found list's shape, with "lost" where that says
 * "found" (the site's own search of lost reports shows those two fields).
 */
const LOST: PetConnectList = { id: 'macc-lost-reports', urlName: 'MACCLostPets', kind: 'lost', home: HOME }

export const MACC_FOUND_URL = petConnectListUrl(FOUND.urlName)
export const MACC_LOST_URL = petConnectListUrl(LOST.urlName)

export const maccFound: Collector = petConnectCollector(FOUND)
export const maccLost: Collector = petConnectCollector(LOST)
