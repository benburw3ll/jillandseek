// A link's site (ADR-0010): two posts on two sites are the pairs nobody has put together yet. Pure
// string work, since packages/core has no URL type: the host of an http or https address, in
// lower case, without a port, its sign-in part or a leading "www.".

/** A link's site: its host without `www.`, or null for words that aren't a web address. */
export function siteOf(url: string): string | null {
  const m = /^https?:\/\/([^/?#]*)/i.exec(url.trim())
  if (m === null) return null
  const authority = (m[1] ?? '').replace(/^.*@/, '')
  const host = (authority.startsWith('[') ? authority.replace(/(\]).*$/, '$1') : authority.replace(/:\d*$/, ''))
    .toLowerCase()
    .replace(/^www\./, '')
    .replace(/\.$/, '')
  return host === '' ? null : host
}

/** Whether two links are on two different sites. A link that can't be read is on no site. */
export function onTwoSites(a: string, b: string): boolean {
  const one = siteOf(a)
  const other = siteOf(b)
  return one !== null && other !== null && one !== other
}

/** A dog's page on 24petconnect.com: `/DetailsMain/<code>/<number>`, or `/<list>/Details/<code>/<number>`. */
const PET_CONNECT_PAGE =
  /^https?:\/\/[^/?#]*\/(?:(DetailsMain)|([^/?#]+)\/Details)\/([A-Za-z0-9]+)\/([A-Za-z0-9]+)\/?(?:[?#]|$)/i

/**
 * The name of the one dog a link reaches, whichever of its site's lists the link goes through, or
 * null for a link no rule here knows, which keeps its exact link. On 24petconnect.com the shelter's
 * code and the animal number name the dog, and three addresses carry them (#31, #105):
 *
 * - `/DetailsMain/<shelter code>/<animal number>`, the page the site's own search opens;
 * - `/<list>/Details/<shelter code>/<animal number>` on a shelter's stray list or adoptable list;
 * - `/<shelter code>/Details/<shelter code>/<animal number>`, a dog on a shelter's own page, whose
 *   list is named by the code itself.
 *
 * So a dog's page reached any of these ways is one dog. A report's page (the found and the lost
 * lists, and any page whose code is the public's, `Public`) keeps its exact link: a report's number
 * is the report's, and a lost report must never be taken for the found dog that carries the same one.
 */
export function dogKeyOf(url: string): string | null {
  if (siteOf(url) !== '24petconnect.com') return null
  const m = PET_CONNECT_PAGE.exec(url.trim())
  if (m === null) return null
  const [, main, list = '', code = '', number = ''] = m
  if (code.toLowerCase() === 'public') return null
  const shelters =
    main !== undefined || /(?:StrayPets|AdoptablePets)$/i.test(list) || list.toLowerCase() === code.toLowerCase()
  return shelters ? `24petconnect.com/${code.toUpperCase()}/${number.toUpperCase()}` : null
}
