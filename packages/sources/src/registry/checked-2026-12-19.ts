import type { SourceEntryInput } from '@jillandseek/core'

// What the check of 2026-12-19 found on 24petconnect.com (#31): the shelters with no list of their
// own name each have a page at their shelter code, and eight of those pages hold dogs. Every page
// was asked for once, ten seconds apart, with Jill and Seek's own User-Agent, after the site's
// robots file and its terms. Facts about the site and its pages only: no animal is named here.
// `entries.ts` adds the eight entries and lays the notes over the entries the registry already held.

export const CHECKED_ON_20261219 = '2026-12-19'

/** What the site said that day, the same for every page of it. */
const SITE =
  "24petconnect.com serves no robots file (404). Its terms of use (the PDF linked from every page, last revised April 2017) are as they were on 2026-12-11: they allow downloading material for personal, non-commercial use, ask for written consent before any public or commercial reuse, forbid use that could damage or impair the site, and say nothing against automated reading. Its pages carry PetPlace's name beside its own. PetPlace's terms (last updated 2023-09-16, read in full) forbid robots without written permission on the sites its owner operates, of which they name only PetPlace.com; 24petconnect.com does not link them. It links its own, which name Pethealth as its owner and operator and call themselves the entire agreement for its use, so its own terms are the ones kept here."

/** What a shelter's own page is, the same for each of the eight. */
const PAGE =
  "The shelter has no list of its own name on the site. The page at its shelter code is the site's \"adopt\" view of the animals the shelter shows, on the grid Minneapolis's lists use: a card gives a name, sex, breed, age, the day the animal came in and the shelter, and no colour, weight or place. The photos sit on petango.com, which is not read, so no photo address is kept. Read whole, at most once an hour, and no dog's own page."

/** That the dogs a shelter reports as found are not on its page. */
const NOT_THE_FOUND =
  "It is not a list of strays: the animals a shelter reports as found show only in the site-wide search, which is a script's request and is not read. A dog here is a stray only when its card says so, and otherwise of unknown kind; it is placed in the shelter's county."

function shelterPage(
  id: string,
  name: string,
  code: string,
  region: string,
  seen: string,
  notes: string = NOT_THE_FOUND,
): SourceEntryInput {
  return {
    id,
    name: `${name}: adoptable dogs`,
    url: `https://24petconnect.com/${code}?at=DOG`,
    region,
    listingKinds: ['shelter-stray', 'unknown'],
    access: 'automatic',
    collector: id,
    checkedOn: CHECKED_ON_20261219,
    checkNote: `${SITE} ${PAGE} ${seen}`,
    notes,
  }
}

const answered = (dogs: number, pages = 1) =>
  `Its page answered a plain request with no bot check and listed ${dogs} dogs${pages > 1 ? `, on ${pages} pages` : ''}.`

/** The eight shelters whose page held dogs on the day. */
export const shelterPages20261219: SourceEntryInput[] = [
  shelterPage(
    'crossroads-adoptable',
    'Crossroads Animal Shelter',
    'PP6083',
    'Buffalo',
    answered(2),
    `${NOT_THE_FOUND} On the check day one of its dogs was named as a stray, with the town and the day it came in, and the site-wide search showed that dog as found and in the shelter's care.`,
  ),
  shelterPage('kandiyohi-humane-adoptable', 'The Humane Society of Kandiyohi County', 'PP25', 'Willmar', answered(9)),
  shelterPage(
    'paws-and-claws-rochester-adoptable',
    'Paws and Claws Humane Society',
    'PP3022',
    'Rochester',
    answered(49, 2),
  ),
  shelterPage(
    'paws-and-claws-hackensack-adoptable',
    'Paws and Claws Rescue and Resort',
    'PP5960',
    'Hackensack',
    answered(10),
  ),
  shelterPage('babinski-adoptable', 'The Babinski Foundation', 'PP5754', 'Pequot Lakes', answered(38, 2)),
  shelterPage('headwaters-adoptable', 'Headwaters Animal Shelter', 'PP648', 'Park Rapids', answered(12)),
  shelterPage(
    'burnett-county-adoptable',
    'Humane Society of Burnett County',
    'PP932',
    'Webster (Wisconsin)',
    answered(12),
    `${NOT_THE_FOUND} The shelter is in Wisconsin, within reach of a dog lost on Minnesota's side of the border.`,
  ),
  shelterPage(
    'sioux-falls-adoptable',
    'Sioux Falls Area Humane Society',
    'PP1956',
    'Sioux Falls (South Dakota)',
    answered(31, 2),
    `${NOT_THE_FOUND} The shelter is in South Dakota, within reach of a dog lost on Minnesota's side of the border. A second code of the same society (PP1957) answered with an empty page and is not read.`,
  ),
]

const READ_THERE = (id: string) =>
  `Since 2026-12-19 the dogs it shows for adoption are read from its page on 24PetConnect: the entry \`${id}\`.`

const EMPTY_THERE = (code: string) =>
  `On 2026-12-19 its page on 24PetConnect (24petconnect.com/${code}) answered a plain request and held no animal, so no collector reads it. The animals it reports as found show there only in the site-wide search, which is a script's request and is not read.`

/**
 * A line added to the notes of an entry the registry already held, by its id: where the same
 * shelter's dogs are read now, or why its page on 24PetConnect is not.
 */
export const petConnectNotes20261219: Record<string, string> = {
  'crossroads-animal-shelter-and-community-veterinary-clinic-buffalo': READ_THERE('crossroads-adoptable'),
  'paws-and-claws-humane-society': READ_THERE('paws-and-claws-rochester-adoptable'),
  'paws-and-claws-rescue-and-resort': READ_THERE('paws-and-claws-hackensack-adoptable'),
  'the-babinski-foundation-lost-and-stray-animals': READ_THERE('babinski-adoptable'),
  'headwaters-animal-shelter': READ_THERE('headwaters-adoptable'),
  'lakes-area-humane-society': EMPTY_THERE('PP6312'),
  'bloomington-animal-control': EMPTY_THERE('PP19940'),
  'animal-humane-society':
    "On 2026-12-19 the site-wide search of 24PetConnect showed animals in the care of its Coon Rapids and Golden Valley sites. Its pages there were not asked for: its own site's robots file refuses AI agents by name and its lost and found page answered 403, so whether to read its animals on another site is the owner's decision (#31).",
}
