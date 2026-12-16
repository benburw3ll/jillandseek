import { FetchFailed, type ImageFetcher, type SharedFetcher, SourceBlocked } from '@jillandseek/sources'
import type { Repository } from '../db/repository.ts'
import type { PhotoPrints } from '../photo-prints/service.ts'
import { blockHost, hostOf, PASSING_FAILURE } from './block.ts'

// The listings' first photos, for their prints (ADR-0011 point 6). After a sweep that read a
// source, the sweep reads the first photo of listings from cleared automatic sources: once per
// listing, through the one fetcher at its pace, at most MAX_PHOTOS_PER_SWEEP, newest first. A photo
// is never read without the model, and never from a source that is not automatic and active.

export const MAX_PHOTOS_PER_SWEEP = 20
/** After this many failed photos in one sweep, the rest wait for the next. */
const MAX_PHOTO_FAILURES = 3

export type PhotosRead = {
  /** Photos asked for. */
  read: number
  made: number
  /** Pictures met on another listing: a "no picture yet" stand-in, with no print. */
  repeat: number
  /** Stand-ins known by their address, recorded without a read. */
  standIn: number
  /** Pictures that were not a JPEG, or that the model could not read. */
  other: number
  failed: number
  blocked: number
}

export type PhotoDeps = {
  repo: Repository
  fetcher: SharedFetcher
  prints: PhotoPrints
  now: () => Date
  log: (line: string) => void
}

/** Reads up to MAX_PHOTOS_PER_SWEEP photos into prints; null when there is no model or no reader. */
export async function readListingPhotos(deps: PhotoDeps): Promise<PhotosRead | null> {
  const imagesFor = deps.fetcher.imagesFor
  if (imagesFor === undefined || (await deps.prints.encoder()) === null) return null
  const result: PhotosRead = { read: 0, made: 0, repeat: 0, standIn: 0, other: 0, failed: 0, blocked: 0 }
  // One reader per host: a block on one photo stops every later photo from that host.
  const readers = new Map<string, ImageFetcher>()
  const blockedHosts = new Set<string>()
  for (const todo of deps.repo.photosToRead(MAX_PHOTOS_PER_SWEEP * 5)) {
    if (result.read >= MAX_PHOTOS_PER_SWEEP || result.failed >= MAX_PHOTO_FAILURES) break
    const host = hostOf(todo.sourceUrl)
    if (host === null || blockedHosts.has(host)) continue
    if (deps.prints.skipStandIn(todo.listingId, todo.photoUrl)) {
      result.standIn++
      continue
    }
    result.read++
    try {
      let reader = readers.get(host)
      if (reader === undefined) {
        reader = imagesFor(todo.sourceUrl)
        readers.set(host, reader)
      }
      const image = await reader.getImage(todo.photoUrl)
      const outcome = await deps.prints.printSweptPicture(todo.listingId, image.bytes)
      if (outcome === 'made') result.made++
      else if (outcome === 'repeat') result.repeat++
      else result.other++
    } catch (error) {
      if (error instanceof SourceBlocked) {
        result.blocked++
        blockedHosts.add(host)
        const at = deps.now().toISOString()
        deps.log(`sweep: source=${todo.sourceId} photo blocked code=blocked-${error.reason}`)
        blockHost(deps.repo, { id: todo.sourceId, url: todo.sourceUrl }, error.reason, at, deps.log)
        continue
      }
      result.failed++
      // A photo that will never read (gone, on another host, not a picture) keeps a row with no
      // print, so it is not asked for again. One a later try can get past leaves none.
      const code = error instanceof FetchFailed ? error.code : 'photo-error'
      if (!PASSING_FAILURE.test(code)) {
        deps.repo.saveListingPrint(
          todo.listingId,
          'sweep',
          { imageHash: null, outcome: 'failed', print: null, model: null },
          deps.now().toISOString(),
        )
      }
    }
  }
  return result
}
