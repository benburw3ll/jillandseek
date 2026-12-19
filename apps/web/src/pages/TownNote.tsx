import { type Dog, type Listing, type Source, townCover } from '@jillandseek/core'
import { Link } from 'wouter'

// The line over a dog's ranked listings when none of them was found in the dog's own town (#95).
// The lists read today cover only some places, and a full page of weak matches must never read
// as "we looked, and your dog isn't there". It says what Jill and Seek holds, and where to look
// by hand: never that the dog isn't there.

const list = (items: string[]) =>
  items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`

const distance = (km: number) => (km < 1 ? 'less than 1 km' : `about ${Math.round(km)} km`)

/** The most lists in several places the line names one by one. With more, it names the places. */
const MOST_LISTS_NAMED = 4

/**
 * The lists Jill and Seek reads by itself today that bring dogs found or seen. A blocked list is
 * not read, and a list of lost posts holds other owners' missing dogs, so both are left out.
 */
export function readLists(sources: readonly Source[]): Source[] {
  return sources.filter(
    (s) => s.access === 'automatic' && s.status === 'active' && s.listingKinds.some((k) => k !== 'lost'),
  )
}

/** What the lists read cover, in one sentence, or null when they could not be loaded. */
function listsSentence(reads: readonly Source[]): string | null {
  if (reads.length === 0) return null
  const regions = [...new Set(reads.map((s) => s.region))]
  const names = reads.map((s) => `“${s.name}”`)
  if (regions.length === 1) {
    const which = reads.length === 1 ? 'The one list' : `The ${reads.length} lists`
    return `${which} Jill and Seek reads by itself cover${reads.length === 1 ? 's' : ''} only ${regions[0]}: ${list(names)}.`
  }
  // Many lists: the places they cover say it, and the Sources page names each list (#31).
  if (reads.length > MOST_LISTS_NAMED) {
    return `The ${reads.length} lists Jill and Seek reads by itself cover only these places: ${list(regions)}.`
  }
  return `The lists Jill and Seek reads by itself are ${list(reads.map((s, i) => `${names[i]} (${s.region})`))}.`
}

export function TownNote({
  dog,
  listings,
  sources,
}: {
  dog: Dog
  /** Every listing ranked against the dog, set-aside ones too. */
  listings: readonly Listing[]
  /** The registry, or null when it could not be loaded: the note then leaves the lists out. */
  sources: readonly Source[] | null
}) {
  const cover = townCover(dog, listings)
  if (cover.inTown > 0) return null
  const town = dog.lastSeenTown
  const none =
    cover.noTown === 0
      ? `None of these dogs was found in ${town}.`
      : `None of these dogs is listed as found in ${town}, and ${cover.noTown === 1 ? 'one gives' : `${cover.noTown} give`} no town at all.`
  const nearest =
    cover.nearestKm === null
      ? null
      : `The nearest ${cover.noTown === 0 ? 'was' : 'that names a town was'} ${distance(cover.nearestKm)} away.`
  const lists = sources === null ? null : listsSentence(readLists(sources))
  return (
    <div className="town-note" role="note" aria-label={`What is held from ${town}`}>
      <p className="town-note__lead">{[none, nearest].filter(Boolean).join(' ')}</p>
      {lists !== null && <p>{lists}</p>}
      <p>
        <Link href={`/sources?find=${encodeURIComponent(town)}`}>Find who holds the dogs found in {town}</Link> on the
        Sources page, and look at their lists by hand.
      </p>
    </div>
  )
}
