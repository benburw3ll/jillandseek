import type { DatabaseSync, SQLInputValue } from 'node:sqlite'
import {
  findTown,
  Instant,
  Listing,
  ListingCandidate,
  type ListingCandidateInput,
  ListingQuery,
  type ListingQueryInput,
  type Page,
  Traits,
} from '@jillandseek/core'
import { json, type Row, transaction } from './rows.ts'

// The listings table. One row per (source_id, source_key): a repeat read moves last_seen_at and
// changes what changed, and never makes a second row (ADR-0005 point 3).

export function listingFromRow(row: Row): Listing {
  return Listing.parse({
    id: row.id,
    sourceId: row.source_id,
    sourceKey: row.source_key,
    url: row.url,
    kind: row.kind,
    species: row.species,
    postedAt: row.posted_at,
    firstSeenAt: row.first_seen_at,
    lastSeenAt: row.last_seen_at,
    goneAt: row.gone_at,
    placeText: row.place_text,
    town: row.town,
    county: row.county,
    lat: row.lat,
    lon: row.lon,
    placePrecision: row.place_precision,
    traits: json(row.traits),
    text: row.text,
    photoUrls: json(row.photo_urls),
    contact: row.contact,
  })
}

/** The source-given columns, the ones a repeat read may change. */
function candidateColumns(c: ListingCandidate): Record<string, SQLInputValue> {
  return {
    url: c.url,
    kind: c.kind,
    species: c.species,
    posted_at: c.postedAt,
    place_text: c.placeText,
    town: c.town,
    county: c.county,
    lat: c.lat,
    lon: c.lon,
    place_precision: c.placePrecision,
    traits: JSON.stringify(c.traits),
    text: c.text,
    photo_urls: JSON.stringify(c.photoUrls),
    contact: c.contact,
  }
}

/** A cursor that can't be read: the API answers 400. */
export class InvalidCursorError extends Error {
  constructor() {
    super('invalid cursor')
  }
}

const encodeCursor = (l: Listing) => Buffer.from(JSON.stringify([l.firstSeenAt, l.id])).toString('base64url')

function decodeCursor(cursor: string): [string, number] {
  try {
    const value = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'))
    if (Array.isArray(value) && Instant.safeParse(value[0]).success && Number.isInteger(value[1])) {
      return [value[0], value[1]]
    }
  } catch {
    // falls through
  }
  throw new InvalidCursorError()
}

export type UpsertResult = { id: number; change: 'new' | 'updated' | 'seen' }

export type ReadResult = { seen: number; new: number; updated: number; gone: number }

export function listingsRepository(db: DatabaseSync) {
  const self = {
    /**
     * Inserts a listing, or, for one already stored, moves its `last_seen_at` to `now`, clears
     * `gone_at` and writes any field that changed. One exception: a listing whose own page was
     * read (`detail_read_at`) got its colours there, and its list card has none, so a candidate
     * with no colours keeps the stored ones. A source whose cards give the colour is not touched:
     * its listings' pages are never read, so a colour its card drops is dropped here too.
     */
    upsertListing(input: ListingCandidateInput, now: string): UpsertResult {
      const c = ListingCandidate.parse(input)
      Instant.parse(now)
      const existing = db
        .prepare('SELECT * FROM listings WHERE source_id = ? AND source_key = ?')
        .get(c.sourceId, c.sourceKey) as Row | undefined
      const keepColors = existing !== undefined && existing.detail_read_at !== null && c.traits.colors.length === 0
      const stored = keepColors ? Traits.safeParse(json(existing.traits)) : null
      // Spreading keeps the traits' key order, so a read that changes nothing else stays "seen".
      const columns = candidateColumns(
        stored?.success ? { ...c, traits: { ...c.traits, colors: stored.data.colors } } : c,
      )
      if (existing === undefined) {
        const names = Object.keys(columns)
        const result = db
          .prepare(
            `INSERT INTO listings (source_id, source_key, first_seen_at, last_seen_at, ${names.join(', ')})
             VALUES (:source_id, :source_key, :now, :now, ${names.map((n) => `:${n}`).join(', ')})`,
          )
          .run({ source_id: c.sourceId, source_key: c.sourceKey, now, ...columns })
        return { id: Number(result.lastInsertRowid), change: 'new' }
      }
      const id = Number(existing.id)
      const changed = Object.entries(columns).some(([name, value]) => existing[name] !== value)
      if (changed) {
        const sets = Object.keys(columns).map((n) => `${n} = :${n}`)
        db.prepare(`UPDATE listings SET ${sets.join(', ')}, last_seen_at = :now, gone_at = NULL WHERE id = :id`).run({
          ...columns,
          now,
          id,
        })
        return { id, change: 'updated' }
      }
      db.prepare('UPDATE listings SET last_seen_at = ?, gone_at = NULL WHERE id = ?').run(now, id)
      return { id, change: 'seen' }
    },

    /**
     * After a full read of a source, marks every listing of that source the read didn't see as
     * gone at `now`. Returns how many were marked. A read that saw nothing marks nothing: a
     * broken or changed page looks the same as an empty one, and pruning would then delete the
     * whole source's listings.
     */
    markGone(sourceId: string, seenKeys: string[], now: string): number {
      Instant.parse(now)
      if (seenKeys.length === 0) return 0
      const result = db
        .prepare(
          `UPDATE listings SET gone_at = :now
           WHERE source_id = :source_id AND gone_at IS NULL
             AND source_key NOT IN (SELECT value FROM json_each(:keys))`,
        )
        .run({ now, source_id: sourceId, keys: JSON.stringify(seenKeys) })
      return Number(result.changes)
    },

    /**
     * Marks every listing of a source gone at `now`, for a read whose pages say the list is
     * empty. Returns how many were marked.
     */
    markAllGone(sourceId: string, now: string): number {
      Instant.parse(now)
      const result = db
        .prepare('UPDATE listings SET gone_at = :now WHERE source_id = :source_id AND gone_at IS NULL')
        .run({ now, source_id: sourceId })
      return Number(result.changes)
    },

    /**
     * Stores one read of a source in one transaction: every listing upserted and, after a full
     * read, the ones it didn't see marked gone. If any write fails, none of them is kept.
     * `saysEmpty` is for a full read with no listing whose pages say the list holds nothing:
     * only then are the source's listings all marked gone. `detailsRead` are the keys of the
     * listings whose own page this read read: none of them is asked for again.
     */
    recordRead(
      sourceId: string,
      candidates: ListingCandidateInput[],
      fullRead: boolean,
      now: string,
      options: { saysEmpty?: boolean; detailsRead?: readonly string[] } = {},
    ): ReadResult {
      const detailsRead = options.detailsRead ?? []
      return transaction(db, () => {
        const result: ReadResult = { seen: 0, new: 0, updated: 0, gone: 0 }
        const keys: string[] = []
        for (const c of candidates) {
          if (c.sourceId !== sourceId) throw new Error('a listing of another source')
          const r = self.upsertListing(c, now)
          keys.push(c.sourceKey)
          result.seen++
          if (r.change === 'new') result.new++
          if (r.change === 'updated') result.updated++
        }
        if (detailsRead.length > 0) {
          db.prepare(
            `UPDATE listings SET detail_read_at = :now
             WHERE source_id = :source_id AND detail_read_at IS NULL
               AND source_key IN (SELECT value FROM json_each(:keys))`,
          ).run({ now, source_id: sourceId, keys: JSON.stringify(detailsRead) })
        }
        if (fullRead && keys.length === 0 && options.saysEmpty) result.gone = self.markAllGone(sourceId, now)
        else if (fullRead) result.gone = self.markGone(sourceId, keys, now)
        return result
      })
    },

    /** The keys of a source's listings whose own page was read: none of them is asked for again. */
    detailReadKeys(sourceId: string): Set<string> {
      const rows = db
        .prepare('SELECT source_key FROM listings WHERE source_id = ? AND detail_read_at IS NOT NULL')
        .all(sourceId) as { source_key: string }[]
      return new Set(rows.map((r) => r.source_key))
    },

    /**
     * Places every stored listing that names a town from the towns table and has no coordinates
     * at that town, as a new read is placed (`placeAtTown`). It is for the listings stored before
     * that, and above all the gone ones, which no sweep reads again. Returns how many it placed.
     */
    placeListingsAtTowns(): number {
      const towns = db
        .prepare('SELECT DISTINCT town FROM listings WHERE lat IS NULL AND lon IS NULL AND town IS NOT NULL')
        .all() as { town: string }[]
      if (towns.length === 0) return 0
      return transaction(db, () => {
        const place = db.prepare(
          `UPDATE listings SET lat = :lat, lon = :lon, place_precision = 'town'
           WHERE town = :town AND lat IS NULL AND lon IS NULL`,
        )
        let placed = 0
        for (const { town } of towns) {
          const found = findTown(town)
          if (found !== null) placed += Number(place.run({ lat: found.lat, lon: found.lon, town }).changes)
        }
        return placed
      })
    },

    /** How many listings each source has that aren't gone. */
    listingCounts(): Record<string, number> {
      const rows = db
        .prepare('SELECT source_id, COUNT(*) AS n FROM listings WHERE gone_at IS NULL GROUP BY source_id')
        .all() as { source_id: string; n: number }[]
      return Object.fromEntries(rows.map((r) => [r.source_id, Number(r.n)]))
    },

    /** Listings newest first (by first seen), cursor-paged, with the Listings page's filters. */
    listListings(input: ListingQueryInput = {}): Page<Listing> {
      const q = ListingQuery.parse(input)
      const where: string[] = []
      const params: Record<string, SQLInputValue> = { limit: q.limit + 1 }
      if (!q.includeGone) where.push('gone_at IS NULL')
      if (q.kind !== undefined) {
        where.push('kind = :kind')
        params.kind = q.kind
      }
      if (q.since !== undefined) {
        where.push('first_seen_at >= :since')
        params.since = q.since
      }
      if (q.until !== undefined) {
        where.push('first_seen_at < :until')
        params.until = q.until
      }
      if (q.town !== undefined) {
        where.push('town = :town COLLATE NOCASE')
        params.town = q.town
      }
      if (q.county !== undefined) {
        where.push('county = :county COLLATE NOCASE')
        params.county = q.county
      }
      if (q.cursor !== undefined) {
        const [firstSeenAt, id] = decodeCursor(q.cursor)
        where.push('(first_seen_at < :c_first OR (first_seen_at = :c_first AND id < :c_id))')
        params.c_first = firstSeenAt
        params.c_id = id
      }
      const sql = `SELECT * FROM listings ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
                   ORDER BY first_seen_at DESC, id DESC LIMIT :limit`
      const rows = (db.prepare(sql).all(params) as Row[]).map(listingFromRow)
      const items = rows.slice(0, q.limit)
      const last = items.at(-1)
      return { items, nextCursor: rows.length > q.limit && last ? encodeCursor(last) : null }
    },

    getListing(id: number): Listing | null {
      const row = db.prepare('SELECT * FROM listings WHERE id = ?').get(id) as Row | undefined
      return row ? listingFromRow(row) : null
    },
  }
  return self
}
