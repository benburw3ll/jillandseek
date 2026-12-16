import type { Listing } from '../listing.ts'

// The pounds a message can name (#106): the public bodies whose strays Jill and Seek reads or
// whose page is in the registry, each with its public phone. A pound's own published number is
// the only phone a message ever holds: never a word of a post's contact lines. Each number sits on
// the line that names its body, which is what the personal-values scan allows it by.

export type Pound = {
  /** The body's own name. */
  name: string
  /** Its public phone. */
  phone: string
  /** The registry's ids of its lists of strays. */
  sourceIds: readonly string[]
  /** A stray's own page on its list, with the animal number as the first group. */
  page: RegExp | null
  /** How a post names it: "they're at Saint Paul Animal Services". */
  said: RegExp
}

const MACC = { name: 'Minneapolis Animal Care and Control', phone: '612-673-6222' }
const SAINT_PAUL = { name: 'Saint Paul Animal Care and Control', phone: '651-266-1100' }

export const POUNDS: readonly Pound[] = [
  {
    ...MACC,
    sourceIds: ['macc-strays'],
    page: /^https:\/\/24petconnect\.com\/MACCStrayPets\/Details\/[A-Za-z0-9]+\/([A-Za-z0-9]{3,20})(?:[/?#]|$)/i,
    said: /\bminneapolis animal (?:care|control)\b|\bmacc\b/i,
  },
  {
    ...SAINT_PAUL,
    sourceIds: ['saint-paul-animal-control'],
    page: null,
    // Not South, North or West St. Paul, which are other towns.
    said: /(?<!\b(?:south|north|west) )\b(?:saint|st\.?) paul animal (?:care|control|services|shelter)\b/i,
  },
]

/** A pound and what is known of the dog there. */
export type AtPound = {
  pound: Pound
  /** Its animal number, when the pound's own list or page gives it. */
  number: string | null
  /**
   * `holds`: the listing is the pound's own record of the dog. `named`: a found post names the
   * pound, which may or may not hold the dog now.
   */
  how: 'holds' | 'named'
}

const NUMBER = /^[A-Za-z0-9]{3,20}$/

/**
 * The pound that holds the listing's dog (the listing is on its list or its page), or the pound a
 * found or stray post names in its words; null when no pound in the table is known.
 */
export function poundOf(listing: Listing): AtPound | null {
  for (const pound of POUNDS) {
    const page = pound.page?.exec(listing.url)?.[1] ?? null
    const own = pound.sourceIds.includes(listing.sourceId)
    if (page !== null || own) {
      const number = page ?? (NUMBER.test(listing.sourceKey) ? listing.sourceKey : null)
      return { pound, number, how: 'holds' }
    }
  }
  if (listing.kind !== 'found' && listing.kind !== 'shelter-stray') return null
  const words = listing.text ?? ''
  const named = POUNDS.find((p) => p.said.test(words))
  return named === undefined ? null : { pound: named, number: null, how: 'named' }
}
