import type { Dog } from '../dog.ts'
import type { Listing } from '../listing.ts'
import { distanceKm, townKey } from '../towns.ts'

// What a dog's results hold from the dog's own town (#95). The lists read today cover only some
// towns, so a full page of ranked listings can hold no dog found where the dog went missing. This
// says so in numbers, for the page to say it plainly. It says what the app holds, never that the
// dog isn't there. Pure: no I/O and no clock.

export type TownCover = {
  /** Listings still at their source that say they were found in the dog's own town. */
  inTown: number
  /** Listings still at their source that name another town. */
  elsewhere: number
  /** Listings still at their source that name no town: never counted as from another one. */
  noTown: number
  /**
   * How far the nearest listing that names another town is from where the dog was last seen, in
   * kilometres, or null when no such listing (or the dog) can be placed on a map.
   */
  nearestKm: number | null
}

/**
 * A listing counts when it is still at its source and is about a dog that was found or seen: a
 * lost post is another owner's missing dog, and a post about another animal is no dog at all.
 */
const counts = (l: Listing) => l.goneAt === null && l.kind !== 'lost' && l.species !== 'other'

/** Counts the dog's listings by where they say they were found, against the dog's own town. */
export function townCover(dog: Pick<Dog, 'lastSeenTown' | 'lat' | 'lon'>, listings: readonly Listing[]): TownCover {
  const own = townKey(dog.lastSeenTown)
  const cover: TownCover = { inTown: 0, elsewhere: 0, noTown: 0, nearestKm: null }
  for (const l of listings) {
    if (!counts(l)) continue
    if (l.town === null || l.town.trim() === '') {
      cover.noTown++
      continue
    }
    if (townKey(l.town) === own) {
      cover.inTown++
      continue
    }
    cover.elsewhere++
    if (dog.lat === null || dog.lon === null || l.lat === null || l.lon === null) continue
    const km = distanceKm({ lat: dog.lat, lon: dog.lon }, { lat: l.lat, lon: l.lon })
    if (cover.nearestKm === null || km < cover.nearestKm) cover.nearestKm = km
  }
  return cover
}
