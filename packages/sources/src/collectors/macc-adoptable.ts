import type { Collector } from '../collector.ts'
import { type PetConnectList, petConnectCollector, petConnectListUrl } from './petconnect.ts'

// Minneapolis Animal Care and Control's adoptable dogs, on 24PetConnect beside its strays (#102).
// Many are strays still in their hold, shown again under the same animal numbers and with a real
// photo where the stray list has the site's stand-in, and some have an adopter waiting. A dog the
// stray list holds stays that one listing, which gains the photo and a line saying it is on this
// list. A dog only here is a listing of its own, a stray only when its card says so. The list is
// read whole, at most once every 30 minutes, and no dog's own page. Its card was seen on
// 2026-12-16 with the stray card's fields, a kennel and the pre-adoption wording; what is a guess
// is said in `petconnect.ts`. Robots and terms are recorded in the registry entry `macc-adoptable`.

const LIST: PetConnectList = {
  id: 'macc-adoptable',
  urlName: 'MACCAdoptablePets',
  kind: 'adoptable',
  home: { town: 'Minneapolis', county: 'Hennepin' },
  sameAnimalsAs: 'macc-strays',
}

export const MACC_ADOPTABLE_URL = petConnectListUrl(LIST.urlName)

export const maccAdoptable: Collector = petConnectCollector(LIST)
