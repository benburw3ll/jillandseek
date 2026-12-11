// What the checks of 2026-12-11 found (#31, #49, #51), keyed by the entry's id. Each page was read
// once with Jill and Seek's own User-Agent, after its site's robots file, and each terms page named
// below was read in full. None of these sources cleared for a collector that day, so every one
// stays a link; the note says what stopped it. `entries.ts` lays these over the entries.

export type Check = {
  checkNote: string
  /** The page's exact address, where the check found the entry's one redirects or is plain http. */
  url?: string
  region?: string
  notes?: string
}

export const CHECKED_ON = '2026-12-11'

const PETANGO =
  "The list itself is a Petango page (ws.petango.com, the PetPoint web service), which the shelter's page links or frames. ws.petango.com serves no robots file (404) and its list pages carry no terms. But www.petango.com now redirects to PetPlace, whose terms of use (last updated 2023-09-16) cover the websites its owner operates and forbid robots, spiders and similar data gathering tools without prior written permission. That is a no until the operator says otherwise in writing, so the list is not read. The list's address carries the shelter's own web-service key, which never goes in this registry."

const SHELTERLUV =
  "Shelterluv's robots file allows everything but /admin/, but its terms of use (version 1.1, effective 2026-10-08) forbid reaching its content by any technology or means other than the ones it provides or authorises, and high-volume automatic processes such as robots, spiders or scripts. So the list is not read."

const CAPTCHA_SCRIPT =
  "The app's fetcher took the page for a bot check, because the page loads a captcha script for its own forms. One more plain request, with the same User-Agent, showed the whole page was served and no check was asked of the reader."

const SQUARESPACE =
  "The site's robots file (Squarespace's) disallows only its config, search, account, api and static paths."

export const checked20261211: Record<string, Check> = {
  'companion-animal-control': {
    checkNote: `${SQUARESPACE} The site links no terms of use, and the page answered a plain request. It says it shows the animals in its care now or earlier in the calendar year, each held 5 days. But the list itself is an Airtable shared view in a frame, and Airtable's robots file disallows /embed/ and shared views (/shr*, /app*/shr*) for every agent. So the list is not read (#49).`,
    region: 'East and north metro',
  },
  'wadena-county-humane-society-stray-animals': {
    checkNote: `Its own robots file disallows only /wp-admin/, and the page answered a plain request. The list is a Shelterluv embed (a saved query of the society's account), drawn by Shelterluv's script. ${SHELTERLUV}`,
  },
  'tri-county-humane-society-st-cloud': {
    checkNote: `Its own robots file disallows only /wp-admin/, and its privacy and terms page says nothing against automated reading. The lost and found page answered a plain request and lists no animals. The strays are labelled on its adoption pages, which are Shelterluv embeds. ${SHELTERLUV}`,
  },
  'humane-society-of-otter-tail-county': {
    checkNote: `Its own robots file allows everything for the generic agent, the site links no terms of use, and the page answered a plain request. It links a list of found and stray animals, which was empty on the day. ${PETANGO}`,
  },
  'lakes-area-humane-society': {
    checkNote: `Its own robots rules allowed the page, the site links no terms of use, and the page answered a plain request. It frames a list of the strays at the shelter. ${PETANGO}`,
    url: 'https://lakesareahumanesociety.org/found%2Flost-animals',
  },
  'the-babinski-foundation-lost-and-stray-animals': {
    checkNote: `${SQUARESPACE} The site links no terms of use, and the page answered a plain request. It frames two lists: the lost animals reported to it, and the strays in its facility. ${PETANGO}`,
    url: 'https://www.babinskifoundation.org/lost-animals',
  },
  'paws-and-claws-humane-society': {
    checkNote: `${SQUARESPACE} Its policies page is about adoptions only, and the page answered a plain request. It frames a list of found dogs. ${PETANGO}`,
    url: 'https://www.pawsandclaws.org/found-dogs',
  },
  'bloomington-animal-control': {
    checkNote: `Robots allow the generic agent (the rules list only theme files), read again on 2026-12-11. ${CAPTCHA_SCRIPT} The page frames a list of the animals now impounded. ${PETANGO}`,
    url: 'https://www.bloomingtonmn.gov/pd/bloomington-animal-shelter',
    notes:
      "The city's animal shelter page. It shows the animals now impounded: the shelter holds strays for Bloomington, Richfield, Eden Prairie and the Minneapolis-Saint Paul airport police.",
  },
  'marshmallow-animal-shelter-marshmallow-foundation': {
    checkNote: `Its robots file asks for a crawl delay of 500 seconds and disallows only /email-addresses/ and /admin/. The site links no terms of use, and its platform's terms of service (RescueGroups, last updated 2020-06-07) bind the shelter and say nothing against automated reading. ${CAPTCHA_SCRIPT} The list said "Animals Found: None" on the day. The site's list of adoptable animals, in the same layout, shows only a name and a photo for each animal, so a collector would need each animal's own page, at a pace the fetcher can't keep yet (it has no crawl delay). No collector was built, and whether to build one is the owner's call. It stays a link.`,
    url: 'https://www.marshmallowfoundation.org/animals/browse?special=Recent+Arrivals',
  },
  'humane-society-of-the-lakes': {
    checkNote:
      'Its robots file allows everything for the generic agent, the site links no terms of use, and the page answered a plain request. It holds advice and a form to report a lost or found pet, and says found animals are posted on its Facebook page. There is no list of animals in the page, so it stays a link.',
  },
  'great-river-rescue-stray-pets': {
    checkNote:
      "Its robots file allows everything, the site links no terms of use, and the page answered a plain request. The strays are posts in the page's own HTML, ten to a page, but the newest was dated May 2023 on the day. It is not a live list, so it is not read.",
  },
  'mesabi-humane-society-current-lost-and-found-pets': {
    checkNote: `Its robots file disallows only /wp-admin/. ${CAPTCHA_SCRIPT} The page shows pictures to click and no text for each animal, so there is nothing a list reader could use. It stays a link.`,
  },
  'lake-of-the-woods-humane-society-lost-and-found': {
    checkNote: `Its robots file disallows only /ajax/ and /apps/ for the generic agent. ${CAPTCHA_SCRIPT} The page holds advice for a lost or found pet and no list of animals. It stays a link.`,
    url: 'https://www.lowhumanesociety.com/lostfound.html',
  },
  'winona-area-humane-society': {
    checkNote: `${SQUARESPACE} The page answered a plain request. It holds instructions and links to PawBoost, Petco Love Lost and Facebook groups, and no list of animals. It stays a link.`,
  },
  'pope-county-humane-society': {
    checkNote:
      'Its robots rules allowed the page, and it answered a plain request. It links report forms on Shelterluv, PawBoost and Petco Love Lost, and holds no list of animals. It stays a link.',
    url: 'https://pchsmn.org/lost-and-found',
  },
  'scruffy-tails-humane-society': {
    checkNote: `${SQUARESPACE} The page answered a plain request. It holds one form to report a lost or found pet, with advice, and no list of animals. It stays a link.`,
    url: 'https://www.scruffytails.org/lost-and-found',
  },
}

/** Notes for entries whose holder a check confirmed, without a check of their own page. */
export const holderNotes: Record<string, string> = {
  'blaine-animal-control':
    'The city site. Its strays are held by Companion Animal Care and Control in Oakdale (the entry `companion-animal-control`), impound only: police bring animals in.',
  'woodbury-animal-control':
    'The city site. Its strays are held by Companion Animal Care and Control in Oakdale (the entry `companion-animal-control`), impound only: police bring animals in.',
}
