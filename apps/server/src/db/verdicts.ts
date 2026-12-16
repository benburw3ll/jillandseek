import type { DatabaseSync } from 'node:sqlite'
import {
  dogKeyOf,
  GiveVerdictBody,
  Instant,
  PairVerdict,
  sameAsKey,
  type Verdict,
  VerdictLine,
  type VerdictLineResult,
  type VerdictRefusal,
} from '@jillandseek/core'
import { shownPhotos } from './fold.ts'
import { linkOf, sameDogOf } from './posts.ts'
import { type Row, transaction } from './rows.ts'

// Verdicts (ADR-0012): what someone saw when they compared a pair's two dogs. One per pair, given
// on the screens or by a look through the API, and never by the app or a model. A verdict covers
// the dog, not the post: when two listings are one dog (#101), a verdict on one is the verdict on
// both. A run never deletes one; deleting either listing does (ON DELETE CASCADE), unless another
// listing of its dog stays, which takes it (`foldInto`). A verdict whose listings' photos changed
// since it was given no longer counts: the pair shows as not compared. The photos are the ones a
// listing shows, its adoptable card's when it has none of its own (#102).

/** What giving a verdict did: the verdict as it is now held, or why it wasn't given. */
export type GiveOutcome =
  | { ok: true; verdict: PairVerdict }
  | { ok: false; code: Extract<VerdictRefusal, 'not-found' | 'not-a-pair' | 'same-dog'> }

const dogsKey = (lostDog: number, otherDog: number) => `${lostDog}:${otherDog}`

/**
 * Which verdict covers each pair, from one look over the verdicts: the newest one given between the
 * same two dogs whose photos are as they were. Null for a pair nobody has compared.
 */
export function verdictsOf(
  db: DatabaseSync,
  sameDog: (id: number) => number = sameDogOf(db),
): (lostId: number, listingId: number) => PairVerdict | null {
  const rows = db
    .prepare(
      `SELECT v.lost_listing_id, v.listing_id, v.verdict, v.note, v.decided_at,
              v.lost_photos_seen = ${shownPhotos('l')} AND v.listing_photos_seen = ${shownPhotos('o')} AS current
       FROM pair_verdicts v
       JOIN listings l ON l.id = v.lost_listing_id
       JOIN listings o ON o.id = v.listing_id
       ORDER BY v.decided_at, v.lost_listing_id, v.listing_id`,
    )
    .all() as Row[]
  const byDogs = new Map<string, PairVerdict>()
  for (const r of rows) {
    if (Number(r.current) !== 1) continue
    byDogs.set(
      dogsKey(sameDog(Number(r.lost_listing_id)), sameDog(Number(r.listing_id))),
      PairVerdict.parse({ verdict: r.verdict, note: r.note, decidedAt: r.decided_at }),
    )
  }
  return (lostId, listingId) => byDogs.get(dogsKey(sameDog(lostId), sameDog(listingId))) ?? null
}

/** A named post: the listing it names, or why it can't be placed. */
type Named = { id: number; kind: string } | { code: 'not-found' | 'ambiguous' }

/**
 * What a look's name for a post names, from one look over the listings: a link names every listing
 * at that link (`linkOf`: on a page that names its dog, every listing of that dog), a short key
 * every listing that carries it (`post_key`): a saved post's, or one that went into a listing a
 * list read, as `namesOf` reads it. A name that reaches two dogs is ambiguous.
 */
function namerOf(db: DatabaseSync, sameDog: (id: number) => number): (name: string) => Named {
  const rows = db.prepare('SELECT id, kind, url, post_key FROM listings ORDER BY id').all() as Row[]
  const byKey = new Map<string, Row[]>()
  const byLink = new Map<string, Row[]>()
  const add = (map: Map<string, Row[]>, key: string, row: Row) => map.set(key, [...(map.get(key) ?? []), row])
  for (const r of rows) {
    if (typeof r.post_key === 'string') add(byKey, r.post_key, r)
    const link = linkOf(String(r.url))
    if (link !== null) add(byLink, link, r)
  }
  return (name) => {
    const link = sameAsKey(name)
    const found = (link === null ? byKey.get(name.trim()) : byLink.get(dogKeyOf(link) ?? link)) ?? []
    const [first] = found
    if (first === undefined) return { code: 'not-found' }
    if (new Set(found.map((r) => sameDog(Number(r.id)))).size > 1) return { code: 'ambiguous' }
    return { id: Number(first.id), kind: String(first.kind) }
  }
}

export function verdictsRepository(db: DatabaseSync) {
  const listingOf = db.prepare('SELECT id, kind FROM listings WHERE id = ?')
  const insert = db.prepare(
    `INSERT INTO pair_verdicts
       (lost_listing_id, listing_id, verdict, note, decided_at, lost_photos_seen, listing_photos_seen)
     SELECT :lost, :other, :verdict, :note, :at, ${shownPhotos('l')}, ${shownPhotos('o')}
     FROM listings l, listings o WHERE l.id = :lost AND o.id = :other`,
  )
  const remove = db.prepare('DELETE FROM pair_verdicts WHERE lost_listing_id = ? AND listing_id = ?')

  /** Deletes every verdict between the two dogs these listings are. Answers how many. */
  function dropBetween(sameDog: (id: number) => number, lostId: number, listingId: number): number {
    const dogs = dogsKey(sameDog(lostId), sameDog(listingId))
    const held = db.prepare('SELECT lost_listing_id, listing_id FROM pair_verdicts').all() as Row[]
    let dropped = 0
    for (const r of held) {
      if (dogsKey(sameDog(Number(r.lost_listing_id)), sameDog(Number(r.listing_id))) !== dogs) continue
      dropped += Number(remove.run(Number(r.lost_listing_id), Number(r.listing_id)).changes)
    }
    return dropped
  }

  function give(
    lostId: number,
    listingId: number,
    verdict: Verdict,
    note: string,
    now: string,
    sameDog: (id: number) => number,
  ): GiveOutcome {
    const lost = listingOf.get(lostId) as Row | undefined
    const other = listingOf.get(listingId) as Row | undefined
    if (lost === undefined || other === undefined) return { ok: false, code: 'not-found' }
    if (lost.kind !== 'lost' || other.kind === 'lost') return { ok: false, code: 'not-a-pair' }
    if (sameDog(lostId) === sameDog(listingId)) return { ok: false, code: 'same-dog' }
    const held = PairVerdict.parse({ verdict, note, decidedAt: now })
    transaction(db, () => {
      dropBetween(sameDog, lostId, listingId)
      insert.run({ lost: lostId, other: listingId, verdict: held.verdict, note: held.note, at: held.decidedAt })
    })
    return { ok: true, verdict: held }
  }

  return {
    /**
     * Gives a pair a verdict, replacing any given before between the same two dogs. Refused when a
     * listing isn't held, when it isn't one lost post and one other listing, or when both are one dog.
     */
    giveVerdict(lostId: number, listingId: number, body: GiveVerdictBody, now: string): GiveOutcome {
      Instant.parse(now)
      const { verdict, note } = GiveVerdictBody.parse(body)
      return give(lostId, listingId, verdict, note, now, sameDogOf(db))
    },

    /** Takes back the verdict between the two dogs these listings are. False when there was none. */
    takeBackVerdict(lostId: number, listingId: number): boolean {
      const sameDog = sameDogOf(db)
      return transaction(db, () => dropBetween(sameDog, lostId, listingId)) > 0
    },

    /**
     * A look's verdicts, each line checked and placed alone, in one transaction: a line names its
     * two posts by link or by the look's key, the lost post on either side. Answers one result per
     * line, in order, with the code of each one that could not be placed.
     */
    saveVerdicts(lines: readonly unknown[], now: string): VerdictLineResult[] {
      Instant.parse(now)
      const sameDog = sameDogOf(db)
      const named = namerOf(db, sameDog)
      const refused = (code: VerdictRefusal, fields: string[]): VerdictLineResult => ({
        outcome: 'refused',
        code,
        fields,
      })
      return transaction(db, () =>
        lines.map((raw): VerdictLineResult => {
          const line = VerdictLine.safeParse(raw)
          if (!line.success) {
            return refused('invalid', [...new Set(line.error.issues.map((i) => String(i.path[0] ?? 'line')))])
          }
          const lost = named(line.data.lost)
          if ('code' in lost) return refused(lost.code, ['lost'])
          const other = named(line.data.other)
          if ('code' in other) return refused(other.code, ['other'])
          // A look may name the two the other way round: the lost post goes first.
          const [l, o] = lost.kind !== 'lost' && other.kind === 'lost' ? [other, lost] : [lost, other]
          const given = give(l.id, o.id, line.data.verdict, line.data.note, now, sameDog)
          return given.ok ? { outcome: 'saved', code: null, fields: [] } : refused(given.code, [])
        }),
      )
    },
  }
}
