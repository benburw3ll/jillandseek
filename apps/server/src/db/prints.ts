import type { DatabaseSync } from 'node:sqlite'
import { transaction } from './rows.ts'

// Photo prints (ADR-0011, migration 0008): the numbers a model on this computer reads from one
// photo, kept only to sort a list by the closest photo. A print is deleted with its dog, its
// listing, or the dog photo it was read from. Nothing here decodes a picture or runs the model.

/** How many numbers one print holds. */
export const PRINT_LENGTH = 384

/** Why a row holds a print or not. */
export type PrintOutcome = 'made' | 'repeat' | 'not-jpeg' | 'failed'

/** Where a listing's picture came from: read by the sweep, or given by the person adding a post. */
export type ListingPrintOrigin = 'sweep' | 'given'

/** One read, as it is stored. `print` is set only when `outcome` is 'made'. */
export type PrintRead = {
  imageHash: string | null
  outcome: PrintOutcome
  print: Float32Array | null
  model: string | null
}

/** A listing whose first photo the sweep may read: its source is automatic and active. */
export type PhotoToRead = { listingId: number; sourceId: string; sourceUrl: string; photoUrl: string }

/** The prints a sort compares: one side's, and each candidate listing's by id. */
export type PrintsToCompare = { from: Float32Array[]; candidates: Map<number, Float32Array> }

/** A print as stored: little-endian float32, whatever the machine. */
export function printToBlob(print: Float32Array): Uint8Array {
  if (print.length !== PRINT_LENGTH) throw new Error('print-length')
  const out = new Uint8Array(PRINT_LENGTH * 4)
  const view = new DataView(out.buffer)
  for (let i = 0; i < PRINT_LENGTH; i++) view.setFloat32(i * 4, print[i] ?? 0, true)
  return out
}

export function printFromBlob(blob: Uint8Array): Float32Array {
  const view = new DataView(blob.buffer, blob.byteOffset, blob.byteLength)
  const print = new Float32Array(PRINT_LENGTH)
  for (let i = 0; i < PRINT_LENGTH; i++) print[i] = view.getFloat32(i * 4, true)
  return print
}

const blobOf = (read: PrintRead) => (read.outcome === 'made' && read.print !== null ? printToBlob(read.print) : null)

export function printsRepository(db: DatabaseSync) {
  return {
    /** Stores the print of one of a dog's photos, replacing any earlier one for that photo. */
    saveDogPrint(dogId: number, photo: string, read: PrintRead, now: string): void {
      transaction(db, () => {
        db.prepare('DELETE FROM photo_prints WHERE dog_id = ? AND photo = ?').run(dogId, photo)
        db.prepare(
          `INSERT INTO photo_prints (dog_id, photo, origin, image_hash, print, outcome, model, made_at)
           SELECT ?, ?, 'dog', ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM dogs WHERE id = ?)`,
        ).run(dogId, photo, read.imageHash, blobOf(read), read.outcome, read.model, now, dogId)
      })
    },

    /**
     * Stores the print of a listing's picture, replacing any earlier one, and answers the outcome
     * kept. A picture the sweep reads that it has already met on another listing is a "no picture
     * yet" stand-in (ADR-0011 point 7): this row and every earlier one with that picture keep no
     * print. A picture a person gave is theirs and is never taken for a stand-in.
     */
    saveListingPrint(listingId: number, origin: ListingPrintOrigin, read: PrintRead, now: string): PrintOutcome {
      return transaction(db, () => {
        let outcome = read.outcome
        if (origin === 'sweep' && read.imageHash !== null) {
          const seen = db
            .prepare(
              `SELECT COUNT(*) AS n FROM photo_prints
               WHERE origin = 'sweep' AND image_hash = ? AND listing_id <> ?`,
            )
            .get(read.imageHash, listingId) as { n: number }
          if (seen.n > 0) {
            outcome = 'repeat'
            db.prepare(
              `UPDATE photo_prints SET outcome = 'repeat', print = NULL
               WHERE origin = 'sweep' AND image_hash = ?`,
            ).run(read.imageHash)
          }
        }
        db.prepare('DELETE FROM photo_prints WHERE listing_id = ?').run(listingId)
        const print = outcome === 'made' ? blobOf(read) : null
        db.prepare(
          `INSERT INTO photo_prints (listing_id, origin, image_hash, print, outcome, model, made_at)
           SELECT ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM listings WHERE id = ?)`,
        ).run(listingId, origin, read.imageHash, print, outcome, read.model, now, listingId)
        return outcome
      })
    },

    /**
     * How many other listings of automatic sources, gone or not, carry this first photo address. A
     * pound gives every dog without a picture the same one; a saved post that copied a pound's
     * address is not counted, since that one is the same dog.
     */
    photoAddressElsewhere(listingId: number, url: string): number {
      const row = db
        .prepare(
          `SELECT COUNT(*) AS n FROM listings l JOIN sources s ON s.id = l.source_id
           WHERE s.access = 'automatic' AND l.id <> ? AND json_extract(l.photo_urls, '$[0]') = ?`,
        )
        .get(listingId, url) as { n: number }
      return row.n
    },

    /**
     * Records a listing's first photo as a "no picture" stand-in without reading it, and takes the
     * print off every listing the sweep read at that same address (ADR-0011 point 7).
     */
    saveStandIn(listingId: number, url: string, now: string): void {
      transaction(db, () => {
        db.prepare(
          `UPDATE photo_prints SET outcome = 'repeat', print = NULL
           WHERE origin = 'sweep' AND listing_id IN
             (SELECT id FROM listings WHERE json_extract(photo_urls, '$[0]') = ?)`,
        ).run(url)
        db.prepare('DELETE FROM photo_prints WHERE listing_id = ?').run(listingId)
        db.prepare(
          `INSERT INTO photo_prints (listing_id, origin, image_hash, print, outcome, model, made_at)
           SELECT ?, 'sweep', NULL, NULL, 'repeat', NULL, ? WHERE EXISTS (SELECT 1 FROM listings WHERE id = ?)`,
        ).run(listingId, now, listingId)
      })
    },

    /** Deletes the print of one of a dog's photos (the photo is being removed). */
    deleteDogPrint(dogId: number, photo: string): void {
      db.prepare('DELETE FROM photo_prints WHERE dog_id = ? AND photo = ?').run(dogId, photo)
    },

    /**
     * Listings whose first photo has not been read, newest first: still at their source, not
     * reunited, and from a source the sweep is cleared to read (automatic and active).
     */
    photosToRead(limit: number): PhotoToRead[] {
      const rows = db
        .prepare(
          `SELECT l.id AS listingId, l.source_id AS sourceId, s.url AS sourceUrl,
                  json_extract(l.photo_urls, '$[0]') AS photoUrl
           FROM listings l JOIN sources s ON s.id = l.source_id
           WHERE s.access = 'automatic' AND s.status = 'active'
             AND l.gone_at IS NULL AND l.reunited_at IS NULL
             AND json_array_length(l.photo_urls) > 0
             AND NOT EXISTS (SELECT 1 FROM photo_prints p WHERE p.listing_id = l.id)
           ORDER BY l.first_seen_at DESC, l.id DESC
           LIMIT ?`,
        )
        .all(limit) as { listingId: number; sourceId: string; sourceUrl: string; photoUrl: unknown }[]
      return rows.flatMap((r) => (typeof r.photoUrl === 'string' ? [{ ...r, photoUrl: r.photoUrl }] : []))
    },

    /** Every dog photo that has no print row yet, for when the model arrives after the photos. */
    dogPhotosWithoutPrint(): { dogId: number; photo: string }[] {
      return db
        .prepare(
          `SELECT d.id AS dogId, j.value AS photo FROM dogs d, json_each(d.photos) j
           WHERE NOT EXISTS (SELECT 1 FROM photo_prints p WHERE p.dog_id = d.id AND p.photo = j.value)
           ORDER BY d.id, j.key`,
        )
        .all() as { dogId: number; photo: string }[]
    },

    /** A dog's own prints and those of the listings ranked against it, made by `model`. */
    dogPrintsToCompare(dogId: number, model: string): PrintsToCompare {
      const from = db
        .prepare(`SELECT print FROM photo_prints WHERE dog_id = ? AND outcome = 'made' AND model = ? ORDER BY id`)
        .all(dogId, model) as { print: Uint8Array }[]
      const candidates = db
        .prepare(
          `SELECT p.listing_id AS id, p.print FROM photo_prints p
           JOIN matches m ON m.listing_id = p.listing_id AND m.dog_id = ?
           WHERE p.outcome = 'made' AND p.model = ?`,
        )
        .all(dogId, model) as { id: number; print: Uint8Array }[]
      return {
        from: from.map((r) => printFromBlob(r.print)),
        candidates: new Map(candidates.map((r) => [r.id, printFromBlob(r.print)])),
      }
    },

    /** For each lost post with a print, its print and those of its paired listings, made by `model`. */
    pairPrintsToCompare(model: string): Map<number, PrintsToCompare> {
      const rows = db
        .prepare(
          `SELECT pr.lost_listing_id AS lostId, lp.print AS lostPrint, pr.listing_id AS id, cp.print AS print
           FROM pairs pr
           JOIN photo_prints lp ON lp.listing_id = pr.lost_listing_id AND lp.outcome = 'made' AND lp.model = ?
           JOIN photo_prints cp ON cp.listing_id = pr.listing_id AND cp.outcome = 'made' AND cp.model = ?`,
        )
        .all(model, model) as { lostId: number; lostPrint: Uint8Array; id: number; print: Uint8Array }[]
      const out = new Map<number, PrintsToCompare>()
      for (const r of rows) {
        let entry = out.get(r.lostId)
        if (entry === undefined) {
          entry = { from: [printFromBlob(r.lostPrint)], candidates: new Map() }
          out.set(r.lostId, entry)
        }
        entry.candidates.set(r.id, printFromBlob(r.print))
      }
      return out
    },

    /** How many prints are held, by outcome. */
    printCounts(): Record<PrintOutcome, number> {
      const counts: Record<PrintOutcome, number> = { made: 0, repeat: 0, 'not-jpeg': 0, failed: 0 }
      const rows = db.prepare('SELECT outcome, COUNT(*) AS n FROM photo_prints GROUP BY outcome').all() as {
        outcome: PrintOutcome
        n: number
      }[]
      for (const r of rows) counts[r.outcome] = r.n
      return counts
    },
  }
}
