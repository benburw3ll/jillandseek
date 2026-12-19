import { SAVED_POSTS_SOURCE, type SourceEntryInput } from '@jillandseek/core'
import { CHECKED_ON, checked20261211, holderNotes } from './checked-2026-12-11.ts'
import { CHECKED_ON_20261216, ownAddress20261216, siteCheckOf } from './checked-2026-12-16.ts'
import { petConnectNotes20261219, shelterPages20261219 } from './checked-2026-12-19.ts'
import { found20261127 } from './found-2026-11-27.ts'

// The registry: every source Jill and Seek knows about, read or not (ADR-0002 point 6). Each entry
// says how it may be read and, where it was checked, what robots rules and terms said and when.
// Only checked facts go in `checkNote`; anything not checked says so. No person's name, and no
// group's member details, ever go here.

// What the robots files said on 2026-11-26 (#15), and what every link entry below has in common.
const ADMIN = 'Robots disallow only admin, search and event-view paths.'
const NO_ROBOTS = 'The site serves no robots file (404).'
const REFUSED = 'Its robots file answered a plain request with 403, so the site is not read.'
const CHALLENGE = 'Its robots file answered with a bot check (403), so the site is not read.'
const NO_LIST = 'Terms were not read, and no page listing impounded dogs was found, so it stays a link.'

// What 24petconnect.com said on 2026-12-11, the same as on 2026-11-26. One host carries three lists.
const PETCONNECT =
  '24petconnect.com serves no robots file (404). Its terms of use (the PDF linked from every page, last revised April 2017) allow downloading material for personal, non-commercial use, ask for written consent before any public or commercial reuse, and forbid use that could damage or impair the site; they say nothing against automated reading. They name an acceptable use policy, and the site links none. The list pages answered plain requests with no bot check.'

function county(id: string, name: string, url: string, robots: string): SourceEntryInput {
  return {
    id,
    name: `${name} animal control and shelters`,
    url,
    region: name,
    listingKinds: ['shelter-stray'],
    access: 'link',
    checkedOn: '2026-11-26',
    checkNote: `${robots} ${NO_LIST}`,
    notes: 'The county site. Which page lists impounded dogs is not yet confirmed.',
  }
}

function city(id: string, name: string, url: string, robots: string): SourceEntryInput {
  return {
    id: `${id}-animal-control`,
    name: `${name} animal control`,
    url,
    region: name,
    listingKinds: ['shelter-stray'],
    access: 'link',
    checkedOn: '2026-11-26',
    checkNote: `${robots} ${NO_LIST}`,
    notes: 'The city site. Which page lists impounded dogs is not yet confirmed.',
  }
}

const entries: SourceEntryInput[] = [
  // Posts the owner pastes in, or a look the owner asked for saves (ADR-0009, ADR-0010).
  {
    id: SAVED_POSTS_SOURCE,
    name: 'Saved posts',
    url: 'https://github.com/benburw3ll/jillandseek/blob/main/docs/adr/0009-saved-posts.md',
    region: 'Minnesota',
    listingKinds: ['lost', 'found', 'shelter-stray', 'sighting', 'unknown'],
    access: 'capture',
    notes:
      'Posts from any site a person can read: pasted on the Add a post page, or saved from a look the owner asked for with pnpm posts:save. The app reads nothing for these. A saved post is never swept and never marked gone by a read; it ends when it is marked reunited, deleted, or not looked at again for 90 days.',
  },

  // The cities and shelters.
  {
    id: 'macc-strays',
    name: 'Minneapolis Animal Care and Control: stray dogs',
    url: 'https://24petconnect.com/MACCStrayPets?at=DOG',
    region: 'Minneapolis',
    listingKinds: ['shelter-stray'],
    access: 'automatic',
    collector: 'macc-strays',
    checkedOn: '2026-12-11',
    checkNote: `${PETCONNECT} The list is titled "Stray Pets at MACC" and shows 30 animals a page. Every page of it is read in one read, at most once every 30 minutes. Since 2026-12-11 each dog's own page is read too, for the colour its card leaves out (#33). Since 2026-12-16 a dog's page is read again once a day while the list still shows the dog, since a pound puts a hurried intake note right later (#109): a page never read comes first, then the one read longest ago, at most 20 pages in one read, and never the page of a dog gone from the list. A dog's page answered a plain request in full. It loads a captcha script and carries no captcha in its own HTML, so the fetcher reads it only when the page holds the dog's description; a page without it is taken for a bot check and blocks the source.`,
    notes:
      'The stray list on 24PetConnect. First checked on 2026-11-26, when only its first page was read; a list longer than 30 dogs was then never read whole.',
  },
  {
    id: 'macc-found-by-residents',
    name: 'Minneapolis Animal Care and Control: dogs found by residents',
    url: 'https://24petconnect.com/MACCFoundPets?at=DOG',
    region: 'Minneapolis',
    listingKinds: ['found'],
    access: 'automatic',
    collector: 'macc-found-by-residents',
    checkedOn: '2026-12-11',
    checkNote: `${PETCONNECT} The list is titled "Pets Reported Found by the Public". Its cards carry a colour and the days since the dog was found, and no weight, age or intake date. Read whole, at most once every 30 minutes, and no report's own page.`,
    notes:
      "Dogs found by residents and held at the finders' homes. The city's find-a-lost-pet page links it. A report gives a street corner and seldom a town, so its place is the county's, not a point.",
  },
  {
    id: 'macc-lost-reports',
    name: 'Minneapolis Animal Care and Control: dogs reported lost',
    url: 'https://24petconnect.com/MACCLostPets?at=DOG',
    region: 'Minneapolis',
    listingKinds: ['lost'],
    access: 'automatic',
    collector: 'macc-lost-reports',
    checkedOn: '2026-12-11',
    checkNote: `${PETCONNECT} The list of lost reports filed with the shelter. On the check day it answered with an empty list ("0 - 0 of 0"), so the shape of its cards is taken from the found list's and was not seen. Read whole, at most once every 30 minutes, and no report's own page.`,
    notes:
      "The first source of lost posts that may be read (ADR-0008). It is the shelter's own list only: the site-wide search for lost reports is a script's request, and is not read.",
  },
  {
    id: 'macc-adoptable',
    name: 'Minneapolis Animal Care and Control: adoptable dogs',
    url: 'https://24petconnect.com/MACCAdoptablePets?at=DOG',
    region: 'Minneapolis',
    listingKinds: ['shelter-stray', 'unknown'],
    access: 'automatic',
    collector: 'macc-adoptable',
    checkedOn: '2026-12-16',
    checkNote: `${PETCONNECT} Read again on 2026-12-16 for this list: the robots file still answered 404 and the terms were as for the three lists above. The list is titled for the shelter's adoptable pets and has the stray list's cards, with a photo, a kennel and the pre-adoption state. Read whole, at most once every 30 minutes, and no dog's own page (#102).`,
    notes:
      "Many of its dogs are strays still in their hold, under the same animal numbers as on the stray list: such a dog stays the stray list's one listing, which gains this list's photo and says an adopter may be waiting. A dog only here is a stray only when its card says so, and otherwise of unknown kind.",
  },

  // The other shelters on 24PetConnect whose own page held dogs on 2026-12-19 (#31).
  ...shelterPages20261219,

  {
    id: 'animal-humane-society',
    name: 'Animal Humane Society',
    url: 'https://www.animalhumanesociety.org/lost-and-found/lost-and-found-pet-resources',
    region: 'Twin Cities metro',
    listingKinds: ['shelter-stray', 'found', 'lost'],
    access: 'link',
    checkedOn: '2026-11-26',
    checkNote:
      'Robots allow the generic agent and block a list of named crawlers. Its lost-and-found page answered a plain fetch with 403 (ADR-0002), so it is not read.',
  },
  {
    id: 'saint-paul-animal-control',
    name: 'Saint Paul Animal Care and Control',
    url: 'https://www.stpaul.gov/departments/safety-inspections/animal-control-information/lost-and-found-pets',
    region: 'Saint Paul',
    listingKinds: ['shelter-stray'],
    access: 'link',
    checkedOn: '2026-11-26',
    checkNote: `Robots allow the generic agent (rules list only theme files). ${NO_LIST}`,
    notes: 'The city site. The page that lists impounded dogs is not yet confirmed.',
  },

  // The seven metro counties (robots read on 2026-11-26, #15).
  county('anoka-county', 'Anoka County', 'https://www.anokacountymn.gov/', ADMIN),
  county('carver-county', 'Carver County', 'https://www.carvercountymn.gov/', REFUSED),
  county('dakota-county', 'Dakota County', 'https://www.co.dakota.mn.us/', NO_ROBOTS),
  county(
    'hennepin-county',
    'Hennepin County',
    'https://www.hennepincounty.gov/',
    'The old domain redirects here. Robots allow everything.',
  ),
  county(
    'ramsey-county',
    'Ramsey County',
    'https://www.ramseycountymn.gov/',
    'The old domain redirects here. Robots disallow search, admin, login, /sites/ and every .pdf and .aspx path.',
  ),
  county('scott-county', 'Scott County', 'https://www.scottcountymn.gov/', CHALLENGE),
  county('washington-county', 'Washington County', 'https://www.washingtoncountymn.gov/', ADMIN),

  // The 10 largest Minnesota cities after Minneapolis (Saint Paul is above; robots read on 2026-11-26, #15).
  city(
    'rochester',
    'Rochester',
    'https://rochestermn.gov/home-property-utilities/animal-control-licenses/',
    'Robots disallow only system paths (/bin/, /config/, /install/, /umbraco/, /views/, /sandbox/).',
  ),
  city('duluth', 'Duluth', 'https://duluthmn.gov/police/information-services/animal-control/', NO_ROBOTS),
  city(
    'bloomington',
    'Bloomington',
    'https://www.bloomingtonmn.gov/node/5898',
    'Robots allow the generic agent (rules list only theme files).',
  ),
  city(
    'brooklyn-park',
    'Brooklyn Park',
    'https://www.brooklynpark.org/animal-control-2/',
    'Robots disallow only event-calendar views.',
  ),
  city(
    'plymouth',
    'Plymouth',
    'https://www.plymouthmn.gov/departments/public-safety/police-/regulations-enforcement/animal-control?locale=en',
    REFUSED,
  ),
  city('woodbury', 'Woodbury', 'https://www.woodburymn.gov/', CHALLENGE),
  city('maple-grove', 'Maple Grove', 'https://www.maplegrovemn.gov/', ADMIN),
  city('blaine', 'Blaine', 'https://www.blainemn.gov/', ADMIN),
  city('lakeville', 'Lakeville', 'https://lakevillemn.gov/1507/Animal-Control', ADMIN),

  // Lost-pet sites and groups.
  {
    id: 'lost-dogs-minnesota',
    name: 'Lost Dogs Minnesota',
    url: 'https://www.facebook.com/LDoMN/',
    region: 'Minnesota',
    listingKinds: ['lost', 'found', 'sighting'],
    access: 'capture',
    notes: "Its posts are in Facebook groups, so it waits on the owner's Facebook decision (ADR-0002 point 5).",
  },
  {
    id: 'pawboost',
    name: 'PawBoost',
    url: 'https://www.pawboost.com/',
    region: 'national',
    listingKinds: ['lost', 'found'],
    access: 'link',
    checkedOn: '2026-11-26',
    checkNote: 'Robots allow everything, yet its pages answered a plain fetch with 403 (ADR-0002), so it is not read.',
  },
  {
    id: 'petco-love-lost',
    name: 'Petco Love Lost',
    url: 'https://lost.petcolove.org/',
    region: 'national',
    listingKinds: ['lost', 'found'],
    access: 'link',
    checkedOn: '2026-11-26',
    checkNote: 'Its pages answered a plain fetch with a bot check (ADR-0002), so it is not read.',
  },
  {
    id: 'pet-fbi',
    name: 'Pet FBI',
    url: 'https://petfbi.org/',
    region: 'national',
    listingKinds: ['lost', 'found'],
    access: 'link',
    checkedOn: '2026-12-07',
    checkNote:
      'Robots allow everything for the generic agent. Its terms of use (last updated 2025-10-24) license personal use, forbid getting information by any means the site does not itself provide, and forbid any other use of its content without its written permission. Its search page loads its reports by script. So it is not read unless Pet FBI says yes in writing.',
    notes:
      "The database Lost Dogs of America and its state pages send people to; Helping Lost Pets merged into it. Asking for permission is the owner's step.",
  },
  {
    id: 'nokill-network',
    name: 'nØkill Network: lost and found, Minnesota',
    url: 'https://www.nokillnetwork.org/lostandfound/minnesota/',
    region: 'national',
    listingKinds: ['lost', 'found'],
    access: 'link',
    checkedOn: '2026-12-07',
    checkNote:
      "Robots allow the generic agent, except /api/, /account/, /admin/ and filtered views. Its developers page, which documents its API, answered the app's own User-Agent with 403, so the site is not read (#50). Its terms page was not reached.",
    notes:
      'The 2026-11-27 research found a documented read-only API of lost and found reports here. Where its reports come from is not named.',
  },
  {
    id: 'petradar',
    name: 'PetRadar',
    url: 'https://www.petradar.org/',
    region: 'national',
    listingKinds: ['lost', 'found'],
    access: 'link',
    checkedOn: '2026-12-10',
    checkNote: "The site answered the app's own User-Agent with a bot check (ADR-0002), so it is not read.",
  },
  {
    id: 'petkey',
    name: 'Petkey Lost Pet Network',
    url: 'https://petkey.org/',
    region: 'national',
    listingKinds: ['lost'],
    access: 'link',
    checkedOn: '2026-12-10',
    checkNote:
      'Its terms of service (last updated 2026-10-08) license personal, non-commercial use and forbid data-mining, scraping, harvesting or copying its content, so it is not read.',
    notes: 'A microchip registry with a public index of lost pets by state.',
  },
  {
    id: 'lostfoundpets-us',
    name: 'LostFoundPets.us',
    url: 'https://lostfoundpets.us/',
    region: 'national',
    listingKinds: ['lost', 'found'],
    access: 'link',
    checkedOn: '2026-12-10',
    checkNote:
      'Robots did not refuse its home page, which answered a plain request with no bot check. Its terms were not read, so it stays a link.',
    notes: 'A volunteer-run national database. On the check day it showed about a dozen reports for the whole country.',
  },
  {
    id: 'facebook-groups',
    name: 'Facebook lost and found pet groups',
    url: 'https://www.facebook.com/',
    region: 'Minnesota',
    listingKinds: ['lost', 'found', 'sighting'],
    access: 'capture',
    checkedOn: '2026-11-26',
    checkNote:
      "Robots disallow everything for the generic agent and say automated collection is prohibited (ADR-0002). Capture waits on the owner's decision.",
  },
  {
    id: 'nextdoor',
    name: 'Nextdoor',
    url: 'https://nextdoor.com/',
    region: 'Minnesota',
    listingKinds: ['lost', 'found', 'sighting'],
    access: 'capture',
    checkedOn: '2026-11-26',
    checkNote:
      "Robots disallow everything for the generic agent except two paths with no lost-pet posts (ADR-0002). Capture waits on the owner's decision.",
  },
  {
    id: 'craigslist-minneapolis',
    name: 'Craigslist Minneapolis: lost and found',
    url: 'https://minneapolis.craigslist.org/',
    region: 'Twin Cities metro',
    listingKinds: ['lost', 'found'],
    access: 'link',
    checkedOn: '2026-12-07',
    checkNote:
      'Robots disallow a few paths (replies and flags), not the listing pages. Its terms of use forbid collecting its content by robots, scripts, scrapers or any automated means, so it is not read.',
  },
  {
    id: 'reddit',
    name: 'Reddit',
    url: 'https://www.reddit.com/',
    region: 'national',
    listingKinds: ['lost', 'found', 'sighting'],
    access: 'link',
    checkedOn: '2026-11-26',
    checkNote: 'Robots disallow everything for the generic agent (ADR-0002), so it is not read.',
  },

  // The places the research of 2026-11-27 found, none of them checked (#52).
  ...found20261127,
]

/** An entry with the check of 2026-12-11 laid over it, where it had one (#31, #49, #51). */
function withCheck(entry: SourceEntryInput): SourceEntryInput {
  const check = checked20261211[entry.id]
  const notes = holderNotes[entry.id]
  if (check === undefined) return notes === undefined ? entry : { ...entry, notes }
  return { ...entry, ...check, checkedOn: CHECKED_ON }
}

/** An entry with what the look of 2026-12-16 found about its site laid over it, where it found something. */
function withSiteCheck(found: SourceEntryInput): SourceEntryInput {
  const url = ownAddress20261216[found.id]
  const entry = url === undefined ? found : { ...found, url }
  const check = siteCheckOf(entry.url)
  if (check === undefined) return entry
  const checkNote = check.replace ? check.checkNote : [entry.checkNote, check.checkNote].filter(Boolean).join(' ')
  return { ...entry, checkNote, checkedOn: CHECKED_ON_20261216 }
}

/** An entry with the line the check of 2026-12-19 added about its shelter's page on 24PetConnect (#31). */
function withPetConnectNote(entry: SourceEntryInput): SourceEntryInput {
  const note = petConnectNotes20261219[entry.id]
  return note === undefined ? entry : { ...entry, notes: [entry.notes, note].filter(Boolean).join(' ') }
}

export const registryEntries: SourceEntryInput[] = entries.map(withCheck).map(withSiteCheck).map(withPetConnectNote)
