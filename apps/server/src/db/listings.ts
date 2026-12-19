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
  placeOf,
  Traits,
  traitsInSavedWords,
} from '@jillandseek/core'
import { foldInto } from './fold.ts'
import { json, type Row, transaction } from './rows.ts'

// The listings table. One row per (source_id, source_key): a repeat read moves last_seen_at and
// changes what changed, and never makes a second row (ADR-0005 point 3).

/**
 * A listing's words: its source's own, then what saved posts of the same link added (#101). The two
 * are stored apart, so a read that replaces the source's words never wipes a post's.
 */
function wordsOf(row: Row): string | null {
  const parts = [row.text, row.saved_words].filter((t): t is string => typeof t === 'string' && t !== '')
  return parts.length === 0 ? null : parts.join('\n\n').slice(0, 20_000)
}

/** A listing's photos: its own, or with none of its own, the one its shelter's adoptable list showed (#102). */
function photosOf(row: Row): unknown {
  const own = json(row.photo_urls)
  return Array.isArray(own) && own.length === 0 && typeof row.adoptable_photo === 'string' ? [row.adoptable_photo] : own
}

/**
 * A listing's kind: its list's own, or `shelter-stray` where the list says `unknown` and a saved
 * post of the same dog said it came in as a stray (`saved_kind`, #31). A list's card that names a
 * kind is believed over the post, and no post makes a list's dog a lost one.
 */
const kindOf = (row: Row): unknown =>
  row.kind === 'unknown' && row.saved_kind === 'shelter-stray' ? 'shelter-stray' : row.kind

/** `kindOf` in SQL, for the queries that pick listings by kind. */
export const KIND_SQL =
  "(CASE WHEN kind = 'unknown' AND saved_kind = 'shelter-stray' THEN 'shelter-stray' ELSE kind END)"

/**
 * A listing's traits: its source's own, and where its card names no breed or no colour, the ones a
 * saved post of the same dog noted (#31). They are read from the post's words each time, never
 * stored: a read of the list can't wipe them, a card that names its own wins, and they leave with
 * the post's words.
 */
function traitsOf(row: Row): unknown {
  const own = json(row.traits)
  if (typeof row.saved_words !== 'string' || row.saved_words === '') return own
  const traits = Traits.safeParse(own)
  if (!traits.success || (traits.data.breeds.length > 0 && traits.data.colors.length > 0)) return own
  const savedAt = Instant.safeParse(row.saved_seen_at ?? row.last_seen_at)
  if (!savedAt.success) return own
  const noted = traitsInSavedWords(row.saved_words, savedAt.data)
  return {
    ...traits.data,
    breeds: traits.data.breeds.length > 0 ? traits.data.breeds : noted.breeds,
    colors: traits.data.colors.length > 0 ? traits.data.colors : noted.colors,
  }
}

export function listingFromRow(row: Row): Listing {
  return Listing.parse({
    id: row.id,
    sourceId: row.source_id,
    sourceKey: row.source_key,
    url: row.url,
    kind: kindOf(row),
    species: row.species,
    postedAt: row.posted_at,
    firstSeenAt: row.first_seen_at,
    lastSeenAt: row.last_seen_at,
    goneAt: row.gone_at,
    reunitedAt: row.reunited_at ?? null,
    adoptable:
      typeof row.adoptable_seen_at === 'string' && typeof row.adoptable_since === 'string'
        ? { since: row.adoptable_since, pending: Number(row.adoptable_pending) === 1 }
        : null,
    placeText: row.place_text,
    town: row.town,
    county: row.county,
    lat: row.lat,
    lon: row.lon,
    placePrecision: row.place_precision,
    traits: traitsOf(row),
    text: wordsOf(row),
    photoUrls: photosOf(row),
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
  /**
   * The photo addresses two animals share, in this read or among the stored listings of these
   * sources: a picture on two dogs' cards is the site's stand-in for none (#102). One animal on
   * two lists counts once. Each is taken off the stored listings here, the gone ones too.
   */
  const standInPhotos = (sources: readonly string[], read: readonly ListingCandidate[]): Set<string> => {
    const owners = new Map<string, Set<string>>()
    const own = (url: string, key: string) => owners.set(url, (owners.get(url) ?? new Set()).add(key))
    for (const c of read) for (const url of c.photoUrls) own(url, c.sourceKey)
    const stored = db
      .prepare(
        'SELECT source_key, photo_urls, adoptable_photo FROM listings WHERE source_id IN (SELECT value FROM json_each(?))',
      )
      .all(JSON.stringify(sources)) as Row[]
    for (const r of stored) {
      const photos = json(r.photo_urls)
      for (const url of Array.isArray(photos) ? photos : []) if (typeof url === 'string') own(url, String(r.source_key))
      if (typeof r.adoptable_photo === 'string') own(r.adoptable_photo, String(r.source_key))
    }
    const stand = new Set([...owners].filter(([, keys]) => keys.size > 1).map(([url]) => url))
    for (const url of stand) {
      db.prepare(
        `UPDATE listings SET photo_urls = (SELECT json_group_array(value) FROM json_each(photo_urls) WHERE value != :url)
         WHERE source_id IN (SELECT value FROM json_each(:sources))
           AND EXISTS (SELECT 1 FROM json_each(photo_urls) WHERE value = :url)`,
      ).run({ url, sources: JSON.stringify(sources) })
      db.prepare(
        'UPDATE listings SET adoptable_photo = NULL WHERE adoptable_photo = :url AND source_id IN (SELECT value FROM json_each(:sources))',
      ).run({ url, sources: JSON.stringify(sources) })
    }
    return stand
  }

  /**
   * Says on a listing that the adoptable list shows it now, with that card's photo and whether a
   * pre-adoption is pending, and brings it back if it was gone. True when more than the time of
   * the read changed.
   */
  const showAdoptable = (id: number, c: ListingCandidate, now: string): boolean => {
    const before = db
      .prepare('SELECT adoptable_since, adoptable_pending, adoptable_photo, gone_at FROM listings WHERE id = ?')
      .get(id) as Row
    const pending = c.adoption === 'pending' ? 1 : 0
    const photo = c.photoUrls[0] ?? null
    db.prepare(
      `UPDATE listings SET adoptable_since = COALESCE(adoptable_since, :now), adoptable_seen_at = :now,
         adoptable_pending = :pending, adoptable_photo = :photo, gone_at = NULL WHERE id = :id`,
    ).run({ now, pending, photo, id })
    return (
      before.adoptable_since === null ||
      Number(before.adoptable_pending) !== pending ||
      before.adoptable_photo !== photo ||
      before.gone_at !== null
    )
  }

  /**
   * Moves what the adoptable list said of a dog from the listing it held alone to the stray
   * list's listing of the same animal, and deletes the first: one dog, one listing. What a saved
   * post added to the first, its verdicts and its print move too, where the stray list's listing
   * has none of its own.
   */
  const moveAdoptable = (from: Row, to: number) => {
    db.prepare(
      `UPDATE listings SET adoptable_since = COALESCE(adoptable_since, :since),
         adoptable_seen_at = COALESCE(adoptable_seen_at, :seen), adoptable_pending = COALESCE(adoptable_pending, :pending),
         adoptable_photo = COALESCE(adoptable_photo, :photo), saved_words = COALESCE(saved_words, :words),
         saved_kind = COALESCE(saved_kind, :savedKind),
         saved_seen_at = COALESCE(saved_seen_at, :savedAt), post_key = COALESCE(post_key, :postKey),
         same_as_key = COALESCE(same_as_key, :sameAsKey),
         same_as_id = CASE WHEN :sameAsId = :to THEN same_as_id ELSE COALESCE(same_as_id, :sameAsId) END
       WHERE id = :to`,
    ).run({
      since: from.adoptable_since ?? null,
      seen: from.adoptable_seen_at ?? null,
      pending: from.adoptable_pending ?? null,
      photo: from.adoptable_photo ?? null,
      words: from.saved_words ?? null,
      savedKind: from.saved_kind ?? null,
      savedAt: from.saved_seen_at ?? null,
      postKey: from.post_key ?? null,
      sameAsKey: from.same_as_key ?? null,
      sameAsId: from.same_as_id ?? null,
      to,
    })
    db.prepare('UPDATE listings SET same_as_id = ? WHERE same_as_id = ? AND id != ?').run(to, Number(from.id), to)
    foldInto(db, Number(from.id), to)
    db.prepare('DELETE FROM listings WHERE id = ?').run(Number(from.id))
  }

  const self = {
    /**
     * Inserts a listing, or, for one already stored, moves its `last_seen_at` to `now`, clears
     * `gone_at` and writes any field that changed. One exception: a listing whose own page was
     * read (`detail_read_at`) got its colours there, and its list card has none, so a candidate
     * with no colours keeps the stored ones; a page read again that names colours replaces them,
     * and one that names none takes nothing away (#109). A source whose cards give the colour is not touched:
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
     * gone at `now`, but for one its shelter's adoptable list still shows (#102). Returns how many were marked. A read that saw nothing marks nothing: a
     * broken or changed page looks the same as an empty one, and pruning would then delete the
     * whole source's listings.
     */
    markGone(sourceId: string, seenKeys: string[], now: string): number {
      Instant.parse(now)
      if (seenKeys.length === 0) return 0
      const result = db
        .prepare(
          `UPDATE listings SET gone_at = :now
           WHERE source_id = :source_id AND gone_at IS NULL AND adoptable_seen_at IS NULL
             AND source_key NOT IN (SELECT value FROM json_each(:keys))`,
        )
        .run({ now, source_id: sourceId, keys: JSON.stringify(seenKeys) })
      return Number(result.changes)
    },

    /**
     * Marks every listing of a source gone at `now`, for a read whose pages say the list is
     * empty, but for one its shelter's adoptable list still shows. Returns how many were marked.
     */
    markAllGone(sourceId: string, now: string): number {
      Instant.parse(now)
      const result = db
        .prepare(
          'UPDATE listings SET gone_at = :now WHERE source_id = :source_id AND gone_at IS NULL AND adoptable_seen_at IS NULL',
        )
        .run({ now, source_id: sourceId })
      return Number(result.changes)
    },

    /**
     * Stores one read of a source in one transaction: every listing upserted and, after a full
     * read, the ones it didn't see marked gone. If any write fails, none of them is kept.
     * `saysEmpty` is for a full read with no listing whose pages say the list holds nothing:
     * only then are the source's listings all marked gone. `detailsRead` are the keys of the
     * listings whose own page this read read: each one's `detail_read_at` moves to `now`, and its
     * page waits a day before it is asked for again (#109).
     *
     * `sameAnimalsAs` names the list of the same shelter that knows the same animals by the same
     * keys, and `adoptableList` says this is the shelter's adoptable list (#102). A dog both show
     * is one listing, the stray list's: the adoptable list's read adds its photo and its line to
     * it and brings it back if it was gone, a full read of it takes the line off the dogs it no
     * longer shows, and a dog it held alone that the stray list now shows moves to the stray
     * list's listing. A photo address two animals share is the site's stand-in, and no photo.
     */
    recordRead(
      sourceId: string,
      candidates: ListingCandidateInput[],
      fullRead: boolean,
      now: string,
      options: {
        saysEmpty?: boolean
        detailsRead?: readonly string[]
        sameAnimalsAs?: string
        adoptableList?: boolean
      } = {},
    ): ReadResult {
      const detailsRead = options.detailsRead ?? []
      const sibling = options.sameAnimalsAs ?? null
      const sources = sibling === null ? [sourceId] : [sourceId, sibling]
      return transaction(db, () => {
        const result: ReadResult = { seen: 0, new: 0, updated: 0, gone: 0 }
        const keys: string[] = []
        const shown: number[] = []
        const parsed = candidates.map((c) => {
          if (c.sourceId !== sourceId) throw new Error('a listing of another source')
          return ListingCandidate.parse(c)
        })
        const stand = standInPhotos(sources, parsed)
        const held = db.prepare('SELECT * FROM listings WHERE source_id = ? AND source_key = ?')
        for (const read of parsed) {
          const c = stand.size === 0 ? read : { ...read, photoUrls: read.photoUrls.filter((u) => !stand.has(u)) }
          keys.push(c.sourceKey)
          result.seen++
          const other = sibling === null ? undefined : (held.get(sibling, c.sourceKey) as Row | undefined)
          if (options.adoptableList && other !== undefined) {
            const alone = held.get(sourceId, c.sourceKey) as Row | undefined
            if (alone !== undefined) moveAdoptable(alone, Number(other.id))
            if (showAdoptable(Number(other.id), c, now)) result.updated++
            shown.push(Number(other.id))
            continue
          }
          const r = self.upsertListing(c, now)
          if (r.change === 'new') result.new++
          if (options.adoptableList) {
            const marked = showAdoptable(r.id, c, now)
            if (r.change === 'updated' || (r.change === 'seen' && marked)) result.updated++
            shown.push(r.id)
          } else {
            if (r.change === 'updated') result.updated++
            if (other !== undefined && typeof other.adoptable_since === 'string') moveAdoptable(other, r.id)
          }
        }
        if (fullRead && options.adoptableList) {
          db.prepare(
            `UPDATE listings SET adoptable_seen_at = NULL
             WHERE source_id IN (SELECT value FROM json_each(:sources)) AND adoptable_seen_at IS NOT NULL
               AND id NOT IN (SELECT value FROM json_each(:shown))`,
          ).run({ sources: JSON.stringify(sources), shown: JSON.stringify(shown) })
        }
        if (detailsRead.length > 0) {
          db.prepare(
            `UPDATE listings SET detail_read_at = :now
             WHERE source_id = :source_id AND source_key IN (SELECT value FROM json_each(:keys))`,
          ).run({ now, source_id: sourceId, keys: JSON.stringify(detailsRead) })
        }
        if (fullRead && keys.length === 0 && options.saysEmpty) result.gone = self.markAllGone(sourceId, now)
        else if (fullRead) result.gone = self.markGone(sourceId, keys, now)
        return result
      })
    },

    /**
     * When each of a source's listings last had its own page read, by key: the sweep asks again only
     * for one read long enough ago (#109). A listing whose page was never read is not in it.
     */
    detailReadTimes(sourceId: string): Map<string, string> {
      const rows = db
        .prepare('SELECT source_key, detail_read_at FROM listings WHERE source_id = ? AND detail_read_at IS NOT NULL')
        .all(sourceId) as { source_key: string; detail_read_at: string }[]
      return new Map(rows.map((r) => [r.source_key, r.detail_read_at]))
    },

    /**
     * Places every stored listing as a new read is placed (`placeOf`): one with no coordinates at
     * its town or postal code, and one put at its town's middle before codes were read at its code
     * (ADR-0013). It is for the listings stored before that, and above all the gone ones, which no
     * sweep reads again. Coordinates a source gave are left alone. Returns how many it placed.
     */
    placeStoredListings(): number {
      const rows = db
        .prepare(
          `SELECT id, town, place_text, lat, lon FROM listings
           WHERE (lat IS NULL AND lon IS NULL) OR (place_precision = 'town' AND place_text IS NOT NULL)`,
        )
        .all() as {
        id: number
        town: string | null
        place_text: string | null
        lat: number | null
        lon: number | null
      }[]
      return transaction(db, () => {
        const move = db.prepare(
          'UPDATE listings SET lat = :lat, lon = :lon, place_precision = :precision WHERE id = :id',
        )
        let placed = 0
        for (const row of rows) {
          const town = row.town === null ? null : findTown(row.town)
          if (row.lat !== null && (row.lat !== town?.lat || row.lon !== town.lon)) continue
          const at = placeOf(row.town, row.place_text)
          if (at === null || (at.lat === row.lat && at.lon === row.lon)) continue
          move.run({ lat: at.lat, lon: at.lon, precision: at.placePrecision, id: row.id })
          placed++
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
        where.push(`${KIND_SQL} = :kind`)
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
