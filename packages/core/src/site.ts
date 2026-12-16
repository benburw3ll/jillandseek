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

/**
 * The name of the one dog a link reaches, whichever of its site's lists the link goes through, or
 * null for a link no rule here knows, which keeps its exact link. On 24petconnect.com a dog's page
 * is `/<list>/Details/<shelter code>/<animal number>`: the shelter's code and the animal number
 * name the dog, so its page on the stray list and on the adoptable list are one dog. A report's
 * page (the found and the lost lists) keeps its exact link: a report's number is the report's, and
 * a lost report must never be taken for the found dog that carries the same one.
 */
export function dogKeyOf(url: string): string | null {
  if (siteOf(url) !== '24petconnect.com') return null
  const m =
    /^https?:\/\/[^/?#]*\/[^/?#]*(?:StrayPets|AdoptablePets)\/Details\/([A-Za-z0-9]+)\/([A-Za-z0-9]+)\/?(?:[?#]|$)/i.exec(
      url.trim(),
    )
  return m === null ? null : `24petconnect.com/${(m[1] ?? '').toUpperCase()}/${(m[2] ?? '').toUpperCase()}`
}
