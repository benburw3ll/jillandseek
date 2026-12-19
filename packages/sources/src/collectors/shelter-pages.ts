import type { Collector } from '../collector.ts'
import { type PetConnectList, petConnectCollector, petConnectListUrl } from './petconnect.ts'

// The shelters on 24PetConnect that have no list of their own name (#31). Each still has a page at
// its shelter code, `/PP0000?at=DOG`: the site's "adopt" view of the dogs the shelter shows, on the
// grid Minneapolis's lists use, read by the same reader. Seen on 2026-12-19:
//
// - A card gives a name, sex, breed words, an age, the day the dog came in and the shelter. It has
//   no colour, no weight and no place, and its photo sits on petango.com, which is not read, so a
//   dog from these pages has no photo here.
// - It is the dogs up for adoption, not a list of strays. A dog is a stray only when its card says
//   so (one shelter names a dog still in its hold "<town> Stray <date>"); otherwise its kind is
//   unknown. The dogs a shelter reports as found show only in the site-wide search, which is a
//   script's request and is not read.
// - A dog is put in its shelter's county, at county precision: the shelter holds it in the home
//   town, and nothing says where in its area the dog came from.
// - A dog's own page is `/<code>/Details/<code>/<number>`, and is never asked for.
// - A code the site does not know answers like an empty list ("0 - 0 of 0"), so a shelter that
//   leaves the site reads as a shelter with no dogs, and its listings are marked gone.
//
// Eight more lists on one host are read once an hour, not every half hour: what a shelter shows
// for adoption changes by the day. Robots and terms are recorded in each registry entry.

/** One shelter's page: the registry entry's id, the shelter's code on the site, and where it is. */
type ShelterPage = { id: string; code: string; town: string; county: string }

const PAGES: readonly ShelterPage[] = [
  { id: 'crossroads-adoptable', code: 'PP6083', town: 'Buffalo', county: 'Wright' },
  { id: 'kandiyohi-humane-adoptable', code: 'PP25', town: 'Willmar', county: 'Kandiyohi' },
  { id: 'paws-and-claws-rochester-adoptable', code: 'PP3022', town: 'Rochester', county: 'Olmsted' },
  { id: 'paws-and-claws-hackensack-adoptable', code: 'PP5960', town: 'Hackensack', county: 'Cass' },
  { id: 'babinski-adoptable', code: 'PP5754', town: 'Pequot Lakes', county: 'Crow Wing' },
  { id: 'headwaters-adoptable', code: 'PP648', town: 'Park Rapids', county: 'Hubbard' },
  // Two over the border, within reach of a dog lost on Minnesota's side of it.
  { id: 'burnett-county-adoptable', code: 'PP932', town: 'Webster, WI', county: 'Burnett' },
  { id: 'sioux-falls-adoptable', code: 'PP1956', town: 'Sioux Falls, SD', county: 'Minnehaha' },
]

/** How often a shelter's page is read, in minutes. */
export const SHELTER_PAGE_MINUTES = 60

const listOf = (page: ShelterPage): PetConnectList => ({
  id: page.id,
  urlName: page.code,
  kind: 'adoptable',
  home: { town: page.town, county: page.county },
  heldAtHome: true,
  everyMinutes: SHELTER_PAGE_MINUTES,
})

/** Each shelter page's address, by its collector's id. */
export const SHELTER_PAGE_URLS: Readonly<Record<string, string>> = Object.fromEntries(
  PAGES.map((p) => [p.id, petConnectListUrl(p.code)]),
)

/** The collectors for the shelters' own pages, one each. */
export const shelterPages: readonly Collector[] = PAGES.map((p) => petConnectCollector(listOf(p)))
