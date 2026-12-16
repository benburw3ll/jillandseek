// What the look of 2026-12-16 found about sites the registry already holds (ADR-0010 point 2):
// their robots rules and terms, read that day, keyed by the site's host, since both are the whole
// site's. Facts about sites only. A note is added after what an earlier check said, unless
// `replace` says it now says it all. `entries.ts` lays these over the entries after the checks of
// 2026-12-11. None of these sites is read by the app because of this.

export type SiteCheck = { checkNote: string; replace?: true }

export const CHECKED_ON_20261216 = '2026-12-16'

const ANIMAL_ALLIES =
  "On 2026-12-16 its robots file allowed everything for every agent (its content signal says yes to search, AI input and AI training), and the site links no terms. Its lost and found page frames a published Google Sheet: docs.google.com's robots file allows /spreadsheet* for every agent with a crawl delay of 1, and Google's terms were not read again for this."

const PETCO_LOVE =
  'On 2026-12-16 the robots file of both lost.petcolove.org and petcolove.org answered 403 to a plain request, and the terms were not reached.'

export const checked20261216: Record<string, SiteCheck> = {
  'pawboost.com': {
    checkNote:
      "Its robots file allows everything (read again on 2026-12-16). Its terms of service (updated June 29, 2020), read in full, say nothing about automated reading. Its list pages open in an ordinary browser with no check, while the app's plain request got 403 on 2026-11-26 and its single-dog pages show a bot check. So a look may open its list pages (ADR-0010), and the app reads nothing from it, its photos included.",
    replace: true,
  },
  'adoptapet.com': {
    checkNote:
      'On 2026-12-16 its robots file allowed /s/ and /shelter/, but its terms of service (updated 2024-01-17) forbid robots and scraping, so nothing of it is read.',
  },
  'animalhumanesociety.org': {
    checkNote:
      'On 2026-12-16 its robots file allowed the generic agent, with a content signal of yes to search, no to AI training and use as reference only, and disallowed ClaudeBot, anthropic-ai, Claude-Web and about 30 other named AI agents. Its terms page answered 403 to a plain request that day, so its terms were not read.',
  },
  'pphsc.com': {
    checkNote:
      'On 2026-12-16 its robots file held Disallow lines with no User-agent line, so it set no rule, and none of them touched these pages. The site links no terms, only a privacy statement that says nothing about automated reading.',
  },
  'animalarkmn.org': {
    checkNote: 'On 2026-12-16 its robots file allowed everything, and no terms were seen on the site.',
  },
  'lost.petcolove.org': { checkNote: PETCO_LOVE },
  'petcolove.org': { checkNote: PETCO_LOVE },
  'mtka.maps.arcgis.com': {
    checkNote:
      "On 2026-12-16 the robots file of mtka.maps.arcgis.com named every agent and disallowed nothing. The app's item, read once through ArcGIS's public sharing interface, is public and carries no terms of its own. Esri's ArcGIS Online terms page (undated) says public content is typically for personal or noncommercial use and that each item's own terms govern it, and says nothing about automated access; an older Esri notice (2014) listed systematic collection or scraping as restricted, and whether Esri's current terms still say so was not checked. The city's own page answered 403 that day, so the city's terms were not read.",
  },
  'minnetonkamn.gov': {
    checkNote:
      "On 2026-12-16 the city's animal control page answered 403 to a plain request, so its robots rules and terms were not read.",
  },
  'lostmydoggie.com': {
    checkNote:
      'On 2026-12-16 its robots file allowed the generic agent and blocked GPTBot and SemrushBot. Its terms were not reached.',
  },
  'fidofinder.com': {
    checkNote:
      'On 2026-12-16 its robots file allowed the generic agent but disallowed about 35 named AI agents, ClaudeBot, Claude-Web and anthropic-ai among them, with a content signal of no to AI training and use as reference only. Its pages were not opened and its terms were not read.',
  },
  'lostfoundpets.us': {
    checkNote:
      'On 2026-12-16 its robots file disallowed, for every agent, its search, report, save, inquiry, add-link and delete-listing scripts and its picture folders. It links no terms page, only a copyright line.',
  },
  'theretrievers.org': {
    checkNote: 'On 2026-12-16 the site linked no terms; its robots file was not read.',
  },
  'animalallies.net': { checkNote: ANIMAL_ALLIES },
  'pet911.org': {
    checkNote:
      'On 2026-12-16 its robots file allowed the generic agent but disallowed its login, print and feed pages and every address with a search or page number, so only the first page of a city list is open. Its terms say nothing about robots or scraping, give a licence for personal use only and claim the content as its own. So a look may open a first page when the owner asks (ADR-0010), and the app would need its written permission.',
  },
  'ruffstartrescue.org': {
    checkNote:
      'On 2026-12-16 its robots file allowed everything, and its terms link leads to a privacy policy that says nothing about automated reading. Its dogs, though, come from Shelterluv, whose terms forbid reaching its content by automated means, so neither the app nor a look reads them.',
  },
}

/** A site's own address, for an entry that held a directory's page about it, by the entry's id. */
export const ownAddress20261216: Record<string, string> = {
  'ruff-start-rescue-princeton': 'https://ruffstartrescue.org/',
}

/** The check of 2026-12-16 for an entry's address, by its host without `www.`, or undefined. */
export function siteCheckOf(url: string): SiteCheck | undefined {
  try {
    return checked20261216[new URL(url).hostname.toLowerCase().replace(/^www\./, '')]
  } catch {
    return undefined
  }
}
