import { z } from 'zod'
import { ListingKind, SourceId, Species } from './kinds.ts'
import { Instant } from './time.ts'
import { distanceKm, findTown } from './towns.ts'
import { checkPlace, Latitude, Longitude, PlacePrecision, Traits, unknownTraits } from './traits.ts'
import { findZip } from './zips.ts'

// A listing is one post or record that might be the dog (ADR-0005 point 2). It is unique by
// (sourceId, sourceKey): a repeat read updates it and never makes a second one.

const candidateFields = {
  sourceId: SourceId,
  /** The source's own id for the post. */
  sourceKey: z.string().min(1).max(200),
  /** The original post, so the owner can always open it. */
  url: z.httpUrl(),
  kind: ListingKind.default('unknown'),
  species: Species.default('unknown'),
  /** When the source says it was posted or taken in. */
  postedAt: Instant.nullable().default(null),
  /** The place as the post gave it. */
  placeText: z.string().max(500).nullable().default(null),
  /** The Minnesota town and county, when known. */
  town: z.string().trim().min(1).max(100).nullable().default(null),
  county: z.string().trim().min(1).max(100).nullable().default(null),
  lat: Latitude.nullable().default(null),
  lon: Longitude.nullable().default(null),
  placePrecision: PlacePrecision.default('unknown'),
  traits: Traits.default(unknownTraits),
  /** The post's own words. */
  text: z.string().max(20_000).nullable().default(null),
  /** The photos' source URLs. A photo is never kept as a picture of its own (ADR-0003). */
  photoUrls: z.array(z.httpUrl()).max(20).default([]),
  /** The contact lines the public post showed, as posted. Local screens only; never logged. */
  contact: z.string().max(2000).nullable().default(null),
}

type Placed = {
  placeText: string | null
  town: string | null
  lat: number | null
  lon: number | null
  placePrecision: PlacePrecision
}

/** A postal code that reaches no further than this says more than a town does (ADR-0013 point 3). */
const SMALL_ZIP_KM = 5
/** A postal code further than this from the town its place names is a slip (ADR-0013 point 4). */
const ZIP_OFF_KM = 30

/**
 * Where a town and the words of a place put it, from the local tables: at its postal code when that
 * is closer than the town (ADR-0013), else at the town, else null. The same for a listing and for
 * a dog entered on the form (`dog.ts`).
 */
export function placeOf(
  townName: string | null,
  placeText: string | null,
): { lat: number; lon: number; placePrecision: 'zip' | 'town' } | null {
  const town = townName === null ? null : findTown(townName)
  const zip = findZip(placeText)
  if (zip !== null && (town === null || distanceKm(town, zip) <= ZIP_OFF_KM)) {
    if (zip.reachKm <= SMALL_ZIP_KM) return { lat: zip.lat, lon: zip.lon, placePrecision: 'zip' }
    if (town === null) return { lat: zip.lat, lon: zip.lon, placePrecision: 'town' }
  }
  return town === null ? null : { lat: town.lat, lon: town.lon, placePrecision: 'town' }
}

/**
 * A listing with no coordinates of its own, put where its town and its place's words say. One that
 * already has coordinates, or that names nothing the tables hold, is unchanged. Without it a post
 * that names only its town is never compared on distance.
 */
export function placeListing<T extends Placed>(listing: T): T {
  if (listing.lat !== null || listing.lon !== null) return listing
  const place = placeOf(listing.town, listing.placeText)
  return place === null ? listing : { ...listing, ...place }
}

/**
 * A dog on a shelter's adoptable list (#102): `listed`, or `pending` when its card says a
 * pre-adoption is pending, an adopter waiting for the stray hold to end.
 */
export const Adoption = z.enum(['listed', 'pending'])
export type Adoption = z.infer<typeof Adoption>

/**
 * What a collector gives for one post: a listing without the fields Jill and Seek sets itself
 * (`id`, `firstSeenAt`, `lastSeenAt`, `goneAt`). The repository's `upsertListing` takes it. A
 * candidate that names a town or a postal code and gives no coordinates comes out placed there. `adoption` is
 * for a card of an adoptable list, and null for any other.
 */
export const ListingCandidate = z
  .object({ ...candidateFields, adoption: Adoption.nullable().default(null) })
  .superRefine(checkPlace)
  .transform(placeListing)
export type ListingCandidate = z.infer<typeof ListingCandidate>
export type ListingCandidateInput = z.input<typeof ListingCandidate>

/** A listing as stored. */
export const Listing = z
  .object({
    id: z.number().int().positive(),
    ...candidateFields,
    /** When a sweep first and last read it. */
    firstSeenAt: Instant,
    lastSeenAt: Instant,
    /** When a full read first missed it. */
    goneAt: Instant.nullable(),
    /**
     * When it was marked reunited, which takes it off every search (ADR-0009 point 6). Only a
     * saved post can be. Left out by a server from before saved posts.
     */
    reunitedAt: Instant.nullable().optional(),
    /**
     * Whether a shelter's adoptable list shows it now (#102): since when the app first saw it
     * there, and whether a pre-adoption is pending. Null when it shows it no longer. Left out by
     * a server from before the adoptable list.
     */
    adoptable: z.object({ since: Instant, pending: z.boolean() }).nullable().optional(),
  })
  .superRefine(checkPlace)
export type Listing = z.infer<typeof Listing>

/** The filters of `GET /api/listings` and the repository's `listListings`. */
export const ListingQuery = z.object({
  kind: ListingKind.optional(),
  /** First seen at or after this moment. */
  since: Instant.optional(),
  /** First seen before this moment. */
  until: Instant.optional(),
  town: z.string().trim().min(1).max(100).optional(),
  county: z.string().trim().min(1).max(100).optional(),
  /** Gone listings are left out unless this is true. */
  includeGone: z.boolean().default(false),
  limit: z.number().int().min(1).max(200).default(50),
  /** The `nextCursor` of the page before. */
  cursor: z.string().min(1).max(200).optional(),
})
export type ListingQuery = z.infer<typeof ListingQuery>
export type ListingQueryInput = z.input<typeof ListingQuery>

/** One page of a cursor-paged list, newest first. */
export type Page<T> = { items: T[]; nextCursor: string | null }
