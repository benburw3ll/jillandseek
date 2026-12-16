import { createHash } from 'node:crypto'
import type { PrintOutcome, PrintRead } from '../db/prints.ts'
import type { Repository } from '../db/repository.ts'
import { isJpeg, loadModelEncoder, type PhotoEncoder } from './encoder.ts'
import { MODEL_ID, modelInPlace, modelPath } from './model.ts'
import { closestPhotoFirst, type PhotoOrder } from './order.ts'
import { namesNoPicture } from './standIn.ts'

// Photo prints for the app (ADR-0011): makes a print from a picture's bytes and stores it with
// its dog or listing, and answers the "Closest photo first" orders. Without the model file every
// call answers 'off' or null and nothing else changes. The log holds ids, counts and codes only.

/** What one picture came to; 'off' when there is no model to read it. */
export type PrintResult = PrintOutcome | 'off'

export type PhotoPrints = {
  /** The model's name when its file is in place, without loading it; null without one. */
  model(): Promise<string | null>
  /** The encoder, loaded on first use; null without the model. */
  encoder(): Promise<PhotoEncoder | null>
  /** One of a dog's own photos, as saved. */
  printDogPhoto(dogId: number, photo: string, bytes: Uint8Array): Promise<PrintResult>
  /**
   * Whether a listing's first photo is a "no picture" stand-in, known by its address alone. When it
   * is, it is recorded so (no print, here and on every listing at that address) and is not read.
   */
  skipStandIn(listingId: number, photoUrl: string): boolean
  /** A listing's first photo, read by the sweep. A picture met on another listing gets no print. */
  printSweptPicture(listingId: number, bytes: Uint8Array): Promise<PrintResult>
  /** A picture the person gave while adding a post. The caller drops it once this returns. */
  printGivenPicture(listingId: number, bytes: Uint8Array): Promise<PrintResult>
  /** Prints every dog photo that has none yet (photos added before the model was set up). */
  catchUpDogPhotos(): Promise<number>
  /** The dog's ranked listings, closest photo first; null when the sort can't be offered. */
  dogOrder(dogId: number): Promise<PhotoOrder | null>
  /** Each lost post's paired listings, closest photo first, by lost post id. */
  pairOrders(): Promise<Map<number, PhotoOrder>>
}

export type PhotoPrintsOptions = {
  repo: Repository
  now: () => Date
  log: (line: string) => void
  /** The data home's cache folder, where `pnpm photos:setup` puts the model. */
  cacheDir: string
  /** Tests give the stand-in here, or null for a computer without the model. */
  encoder?: PhotoEncoder | null
}

/** A missing file is looked for again at most this often, so setup works without a restart. */
const RECHECK_MS = 60_000

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')

export function createPhotoPrints(options: PhotoPrintsOptions): PhotoPrints {
  const { repo, log } = options
  const path = modelPath(options.cacheDir)
  const now = () => options.now().toISOString()
  let inPlace = false
  let checkedAt = Number.NEGATIVE_INFINITY
  let loading: Promise<PhotoEncoder | null> | null = null
  let loadFailed = false

  const model = async (): Promise<string | null> => {
    if (options.encoder !== undefined) return options.encoder?.model ?? null
    if (loadFailed) return null
    if (!inPlace && Date.now() - checkedAt >= RECHECK_MS) {
      checkedAt = Date.now()
      inPlace = await modelInPlace(path)
    }
    return inPlace ? MODEL_ID : null
  }

  const encoder = async (): Promise<PhotoEncoder | null> => {
    if (options.encoder !== undefined) return options.encoder
    if ((await model()) === null) return null
    loading ??= loadModelEncoder(path).then(
      (e) => {
        log(`photo-prints: on model=${e.model}`)
        return e
      },
      () => {
        loadFailed = true
        log('photo-prints: off code=load-failed')
        return null
      },
    )
    return loading
  }

  /** One picture read into what is stored: its hash, and a print when it is a JPEG the model reads. */
  const read = async (e: PhotoEncoder, bytes: Uint8Array): Promise<PrintRead> => {
    const imageHash = sha256(bytes)
    if (!isJpeg(bytes)) return { imageHash, outcome: 'not-jpeg', print: null, model: null }
    try {
      return { imageHash, outcome: 'made', print: await e.encode(bytes), model: e.model }
    } catch {
      return { imageHash, outcome: 'failed', print: null, model: null }
    }
  }

  const printDogPhoto = async (dogId: number, photo: string, bytes: Uint8Array): Promise<PrintResult> => {
    const e = await encoder()
    if (e === null) return 'off'
    const r = await read(e, bytes)
    repo.saveDogPrint(dogId, photo, r, now())
    return r.outcome
  }

  return {
    model,
    encoder,
    printDogPhoto,
    skipStandIn(listingId, photoUrl) {
      if (!namesNoPicture(photoUrl) && repo.photoAddressElsewhere(listingId, photoUrl) === 0) return false
      repo.saveStandIn(listingId, photoUrl, now())
      return true
    },
    async printSweptPicture(listingId, bytes) {
      const e = await encoder()
      if (e === null) return 'off'
      return repo.saveListingPrint(listingId, 'sweep', await read(e, bytes), now())
    },
    async printGivenPicture(listingId, bytes) {
      const e = await encoder()
      if (e === null) return 'off'
      return repo.saveListingPrint(listingId, 'given', await read(e, bytes), now())
    },
    async catchUpDogPhotos() {
      if ((await encoder()) === null) return 0
      let made = 0
      for (const { dogId, photo } of repo.dogPhotosWithoutPrint()) {
        const file = repo.readPhoto(dogId, photo)
        if (file === null) continue
        if ((await printDogPhoto(dogId, photo, file.bytes)) === 'made') made++
      }
      return made
    },
    async dogOrder(dogId) {
      const m = await model()
      return m === null ? null : closestPhotoFirst(repo.dogPrintsToCompare(dogId, m))
    },
    async pairOrders() {
      const m = await model()
      const out = new Map<number, PhotoOrder>()
      if (m === null) return out
      for (const [lostId, prints] of repo.pairPrintsToCompare(m)) {
        const order = closestPhotoFirst(prints)
        if (order !== null) out.set(lostId, order)
      }
      return out
    },
  }
}
