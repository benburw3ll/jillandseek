import type { DatabaseSync } from 'node:sqlite'
import {
  Band,
  dogKeyOf,
  Instant,
  type Listing,
  ListingKind,
  listingOfPost,
  postKey,
  SAVED_POSTS_SOURCE,
  SavedPostInput,
  type SavedPostResult,
  sameAsKey,
  shapesOf,
} from '@jillandseek/core'
import { z } from 'zod'
import { foldInto, keepWhatStays } from './fold.ts'
import { KIND_SQL, listingFromRow, listingsRepository } from './listings.ts'
import { type Row, transaction } from './rows.ts'

// Saved posts (ADR-0009): posts the owner pasted in, or a look saved, stored as listings of the
// one saved-posts source. The link is a post's identity, so saving one already held updates it
// and never makes a second. A saved post is never swept or marked gone by a read; it ends when it
// is marked reunited, deleted, or not looked at again for 90 days (the prune).
//
// One dog is one dog, however many records of it are held (#101). The link is a post's identity,
// and a look's key (`post_key`) tells posts apart only when one link holds several: a post with
// no key and one with a key at the same link are the same post while the link holds one post, and
// two keys at one link are two posts. A post whose link a list the sweep reads already holds is
// not saved twice: its words are added to that one listing. A post's sameAs is kept as written and
// linked once the older record it names is held, whatever order the posts come in. And two
// listings that share one link are one dog to the pairing, unless they carry two keys.
//
// A link on a site whose pages name the dog (`dogKeyOf`: 24PetConnect's shelter code and animal
// number) is that dog's, whichever of the shelter's lists it goes through (#105): every listing at
// it is one dog, and a saved post at it goes into the one listing a list read holds of the dog,
// whether it was saved before or after the sweep read it. Any other link is a post's exact link.

/** Where a link puts a listing: the dog its page names (`dogKeyOf`), or else its exact link (`postKey`). */
export const linkOf = (url: string): string | null => dogKeyOf(url) ?? postKey(url)

/** The listings at each link (as `linkOf` gives it, without a key), the oldest first. */
function byLinkOf(rows: readonly Row[]): Map<string, Row[]> {
  const byLink = new Map<string, Row[]>()
  for (const r of rows) {
    const link = linkOf(String(r.url))
    if (link !== null) byLink.set(link, [...(byLink.get(link) ?? []), r])
  }
  return byLink
}

/** Whether every one of these listings is at a page that names its dog (`dogKeyOf`). */
const namedDog = (held: readonly Row[]) => held.every((r) => dogKeyOf(String(r.url)) !== null)

/**
 * Whether the listings at one link are one dog: one listing, the listings at a page that names its
 * dog, or one saved post and one listing a list read (a post saved before a list read the same
 * page) that don't carry two keys. A link several saved posts or several listings of the lists
 * share is a page with several dogs on it.
 */
function oneDogAt(held: readonly Row[]): boolean {
  if (held.length === 1 || namedDog(held)) return true
  const saved = held.filter((r) => r.source_id === SAVED_POSTS_SOURCE)
  const [post, listing] = [saved[0], held.find((r) => r.source_id !== SAVED_POSTS_SOURCE)]
  if (held.length !== 2 || saved.length !== 1 || post === undefined || listing === undefined) return false
  return post.post_key === null || listing.post_key === null || post.post_key === listing.post_key
}

const LISTING_NAMES = 'SELECT id, url, source_id, same_as_id, post_key FROM listings ORDER BY id'

/**
 * Which dog each listing is, known by its oldest listing: listings joined by a sameAs, and the
 * listings at one link that are one dog (`oneDogAt`).
 */
export function sameDogOf(db: DatabaseSync): (id: number) => number {
  const rows = db.prepare(LISTING_NAMES).all() as Row[]
  const parent = new Map<number, number>()
  const find = (id: number): number => {
    let at = id
    for (let up = parent.get(at); up !== undefined && up !== at; up = parent.get(at)) at = up
    return at
  }
  const join = (a: number, b: number) => {
    const [x, y] = [find(a), find(b)]
    if (x !== y) parent.set(Math.max(x, y), Math.min(x, y))
  }
  for (const r of rows) if (r.same_as_id !== null) join(Number(r.id), Number(r.same_as_id))
  for (const held of byLinkOf(rows).values()) {
    const [first, ...rest] = held
    if (first === undefined || rest.length === 0 || !oneDogAt(held)) continue
    for (const r of rest) join(Number(first.id), Number(r.id))
  }
  return find
}

/**
 * What a sameAs names, from one look over the listings: a post's key (a saved post's, or one that
 * went into a listing a list read), a link, or a link with a key after its `#`. Keys are a page's
 * own, so a key that several posts carry names none, and so does a link that several dogs share
 * (`oneDogAt`): the answer is then not found, never a guess. Undefined while nothing is named.
 */
function namesOf(db: DatabaseSync): (named: string) => number | undefined {
  const rows = db.prepare(LISTING_NAMES).all() as Row[]
  const one = (held: readonly Row[]) => (held.length === 1 ? Number(held[0]?.id) : undefined)
  const byKey = new Map<string, Row[]>()
  for (const r of rows) if (typeof r.post_key === 'string') byKey.set(r.post_key, [...(byKey.get(r.post_key) ?? []), r])
  const byLink = byLinkOf(rows)
  return (named) => {
    const link = sameAsKey(named)
    if (link === null) return one(byKey.get(named.trim()) ?? [])
    const held = byLink.get(dogKeyOf(link) ?? link) ?? []
    const key = named.includes('#') ? named.slice(named.indexOf('#') + 1).trim() : ''
    const keyed = held.filter((r) => key !== '' && r.post_key === key)
    if (keyed.length > 0) return one(keyed)
    return oneDogAt(held) ? Number(held[0]?.id) : undefined
  }
}

/**
 * Links every listing whose sameAs is not linked yet to the older record it names, once that
 * record is held, whatever order the two came in. A sameAs that names the listing itself links
 * nothing. The newly linked listing's pairs go, to be made again without the other record.
 * Answers how many it linked.
 */
export function resolveSameAs(db: DatabaseSync): number {
  const pending = db
    .prepare('SELECT id, same_as_key FROM listings WHERE same_as_key IS NOT NULL AND same_as_id IS NULL ORDER BY id')
    .all() as Row[]
  if (pending.length === 0) return 0
  const named = namesOf(db)
  const link = db.prepare('UPDATE listings SET same_as_id = ? WHERE id = ?')
  const drop = db.prepare('DELETE FROM pairs WHERE lost_listing_id = ? OR listing_id = ?')
  return transaction(db, () => {
    let linked = 0
    for (const p of pending) {
      const id = Number(p.id)
      const older = named(String(p.same_as_key))
      if (older === undefined || older === id) continue
      link.run(older, id)
      drop.run(id, id)
      linked++
    }
    return linked
  })
}

/**
 * The post's lines the source's own words don't already hold: what a post adds to a listing a
 * list read. Empty, never null, so the listing still shows a post was merged into it.
 */
function wordsToAdd(sourceWords: unknown, postWords: string | null | undefined): string {
  const held = typeof sourceWords === 'string' ? sourceWords.toLowerCase() : ''
  return (postWords ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '' && !held.includes(line.toLowerCase()))
    .join('\n')
}

/**
 * Keeps a post's sameAs as written, to be linked once the record it names is held. A new name
 * unlinks the old one. True when it changed.
 */
function keepSameAs(db: DatabaseSync, id: number, sameAs: string | null): boolean {
  if (sameAs === null) return false
  const set = db
    .prepare('UPDATE listings SET same_as_key = :key, same_as_id = NULL WHERE id = :id AND same_as_key IS NOT :key')
    .run({ key: sameAs, id })
  return Number(set.changes) > 0
}

/** A post's kind as it is kept beside its words in a list's listing (`saved_kind`): null when it names none. */
const savedKindOf = (kind: unknown): string | null => (typeof kind === 'string' && kind !== 'unknown' ? kind : null)

/**
 * Folds a saved post's own listing into the listing a list read of the same dog, and deletes it:
 * whatever named it names that listing now, and its verdicts and print go with it (`foldInto`).
 */
function foldCopy(db: DatabaseSync, copyId: number, heldId: number): void {
  const old = db.prepare('SELECT same_as_key FROM listings WHERE id = ?').get(copyId) as Row
  db.prepare('UPDATE listings SET same_as_id = ? WHERE same_as_id = ? AND id != ?').run(heldId, copyId, heldId)
  foldInto(db, copyId, heldId)
  db.prepare('DELETE FROM listings WHERE id = ?').run(copyId)
  if (typeof old.same_as_key === 'string') keepSameAs(db, heldId, old.same_as_key)
}

/**
 * Folds every saved post at a page that names its dog (`dogKeyOf`) into the one listing a list
 * read holds of that dog (#105), as saving it again would: a post saved before the sweep first read
 * the dog, and one whose link reaches the dog through another of its shelter's lists. Its lines
 * the listing doesn't hold are added to the post's words there, with its key and the time of its
 * save. A post marked reunited is left as it is, since that mark never goes on a list's listing;
 * the pairing still takes it as the same dog. Answers how many it folded.
 */
export function foldSavedCopies(db: DatabaseSync): number {
  const rows = db
    .prepare(
      'SELECT id, url, source_id, kind, post_key, text, saved_words, saved_seen_at, last_seen_at, reunited_at FROM listings ORDER BY id',
    )
    .all() as Row[]
  const dogs = new Map<string, Row[]>()
  for (const r of rows) {
    const dog = dogKeyOf(String(r.url))
    if (dog !== null) dogs.set(dog, [...(dogs.get(dog) ?? []), r])
  }
  const folds = [...dogs.values()].flatMap((held) => {
    const swept = held.filter((r) => r.source_id !== SAVED_POSTS_SOURCE)
    const copies = held.filter((r) => r.source_id === SAVED_POSTS_SOURCE && r.reunited_at === null)
    const [to] = swept
    return swept.length === 1 && to !== undefined ? copies.map((copy) => ({ copy, to: Number(to.id) })) : []
  })
  if (folds.length === 0) return 0
  return transaction(db, () => {
    const listing = db.prepare('SELECT text, saved_words, saved_seen_at FROM listings WHERE id = ?')
    for (const { copy, to } of folds) {
      const held = listing.get(to) as Row
      const words = [held.saved_words, wordsToAdd(`${held.text ?? ''}\n${held.saved_words ?? ''}`, copy.text as string)]
        .filter((w): w is string => typeof w === 'string' && w !== '')
        .join('\n')
      const seen = [held.saved_seen_at, copy.last_seen_at]
        .filter((t): t is string => typeof t === 'string')
        .sort()
        .at(-1)
      db.prepare(
        `UPDATE listings SET saved_words = ?, saved_seen_at = ?, post_key = COALESCE(post_key, ?),
           saved_kind = COALESCE(saved_kind, ?) WHERE id = ?`,
      ).run(words, seen ?? null, copy.post_key ?? null, savedKindOf(copy.kind), to)
      foldCopy(db, Number(copy.id), to)
    }
    return folds.length
  })
}

/** What taking a post out of a listing a list read clears: all a saved post put there. */
export const TAKE_OUT =
  'saved_words = NULL, saved_kind = NULL, saved_seen_at = NULL, post_key = NULL, same_as_key = NULL, same_as_id = NULL'

const refused = (code: string, fields: string[] = []): SavedPostResult => ({
  outcome: 'refused',
  id: null,
  code,
  kind: null,
  fields,
  wanted: shapesOf(fields),
  sameAs: null,
  pairs: 0,
  matches: [],
})

export function postsRepository(db: DatabaseSync) {
  const listings = listingsRepository(db)

  /** Takes a listing off every search: its pairs and matches go now, and no run makes them again. */
  const dropSearches = (id: number) => {
    db.prepare('DELETE FROM pairs WHERE lost_listing_id = ? OR listing_id = ?').run(id, id)
    db.prepare('DELETE FROM matches WHERE listing_id = ?').run(id)
  }

  /**
   * Each link a list the sweep reads holds, as `linkOf` gives it, to its listing. A link several of
   * its listings share is a list's page, not one dog's, so no post goes into it.
   */
  const sweptLinks = (): Map<string, number> => {
    const rows = db.prepare('SELECT id, url FROM listings WHERE source_id != ?').all(SAVED_POSTS_SOURCE) as Row[]
    const links = new Map<string, number | null>()
    for (const r of rows) {
      const link = linkOf(String(r.url))
      if (link !== null) links.set(link, links.has(link) ? null : Number(r.id))
    }
    return new Map([...links].filter((e): e is [string, number] => e[1] !== null))
  }

  const keepSameAsOf = (id: number, sameAs: string | null) => keepSameAs(db, id, sameAs)

  /** Marks a listing reunited at `now`, once: it leaves every search. True when it changed. */
  const markOnce = (id: number, now: string): boolean => {
    const set = db.prepare('UPDATE listings SET reunited_at = ? WHERE id = ? AND reunited_at IS NULL').run(now, id)
    if (Number(set.changes) === 0) return false
    dropSearches(id)
    return true
  }

  type Made = NonNullable<ReturnType<typeof listingOfPost>>
  type Held = { id: number; sourceKey: string; postKey: string | null }

  /** The saved posts at one link (as `postKey` gives it, without a key), the oldest first. */
  const savedAt = (link: string): Held[] =>
    (
      db
        .prepare(
          `SELECT id, source_key, post_key FROM listings WHERE source_id = :source
             AND (source_key = :link OR (instr(source_key, '#') > 0 AND substr(source_key, 1, instr(source_key, '#') - 1) = :link))
           ORDER BY id`,
        )
        .all({ source: SAVED_POSTS_SOURCE, link }) as Row[]
    ).map((r) => ({
      id: Number(r.id),
      sourceKey: String(r.source_key),
      postKey: typeof r.post_key === 'string' ? r.post_key : null,
    }))

  /**
   * Which saved post at its link a post is. A key names its own post, and a post with no key is
   * the link's one post. While a link holds one post, a post with a key and one without are that
   * post; once it holds several, a key that none of them has is a new post.
   */
  const samePost = (held: readonly Held[], key: string | null): Held | undefined => {
    if (key !== null)
      return (
        held.find((h) => h.postKey === key) ?? (held.length === 1 && held[0]?.postKey === null ? held[0] : undefined)
      )
    return held.length === 1 ? held[0] : held.find((h) => h.postKey === null)
  }

  /**
   * A post whose link a list the sweep reads already holds (#101): that one listing is kept, and
   * the post's lines its own words don't hold are added to it, apart from them, so the next read
   * keeps them, with the post's key and the time of the save. A copy saved before, under the saved
   * posts, is folded in and deleted, and whatever named it names this listing now, its verdicts and print
   * with it (`foldInto`). A post's
   * reunited mark is never put on the list's listing: the list says when its dog has left.
   */
  const mergeInto = (heldId: number, made: Made, key: string | null, copy: Held | undefined, now: string) => {
    const held = db.prepare('SELECT text, saved_words FROM listings WHERE id = ?').get(heldId) as Row
    const words = wordsToAdd(held.text, made.candidate.text)
    let changed = false
    if (held.saved_words !== words) {
      db.prepare('UPDATE listings SET saved_words = ? WHERE id = ?').run(words, heldId)
      changed = true
    }
    // The post's kind is kept beside its words: the list's own kind is the list's to give (#31).
    const kinded = db
      .prepare('UPDATE listings SET saved_kind = :kind WHERE id = :id AND saved_kind IS NOT :kind')
      .run({ kind: savedKindOf(made.candidate.kind), id: heldId })
    if (Number(kinded.changes) > 0) changed = true
    db.prepare('UPDATE listings SET saved_seen_at = ? WHERE id = ?').run(now, heldId)
    const keyed = db
      .prepare('UPDATE listings SET post_key = ? WHERE id = ? AND post_key IS NULL')
      .run(key ?? copy?.postKey ?? null, heldId)
    if (Number(keyed.changes) > 0 && (key ?? copy?.postKey) != null) changed = true
    if (copy !== undefined) {
      foldCopy(db, copy.id, heldId)
      changed = true
    }
    if (keepSameAsOf(heldId, made.sameAs)) changed = true
    return changed
  }

  /**
   * Saves one post at `now`, in its own transaction, so one that fails never stops the others.
   * `swept` is each link one listing of the lists holds; `sent` is each link this save sends
   * with the keys sent for it, so a page several posts share is known from the first of them.
   */
  const saveOne = (
    input: unknown,
    now: string,
    swept: ReadonlyMap<string, number>,
    sent: ReadonlyMap<string, ReadonlySet<string>>,
  ): SavedPostResult => {
    const parsed = SavedPostInput.safeParse(input)
    if (!parsed.success) {
      return refused('invalid', [...new Set(parsed.error.issues.map((i) => String(i.path[0] ?? 'post')))])
    }
    const made = listingOfPost(parsed.data, now)
    const link = postKey(parsed.data.link)
    if (made === null || link === null) return refused('link-too-long', ['link'])
    const key = parsed.data.key ?? null
    try {
      return transaction(db, (): SavedPostResult => {
        const held = savedAt(link)
        const own = samePost(held, key)
        const dog = dogKeyOf(link)
        const sweptId = swept.get(dog ?? link)
        const sweptKey =
          sweptId === undefined
            ? null
            : ((db.prepare('SELECT post_key FROM listings WHERE id = ?').get(sweptId) as Row).post_key as string | null)
        // Several posts at the link: another saved one, another key in this save, or another key
        // that went into the list's listing. Then the list's listing is none of them for certain.
        // A page that names its dog is that one dog, however many posts link to it.
        const shared =
          dog === null &&
          (held.some((h) => h !== own) ||
            (sent.get(link)?.size ?? 0) > 1 ||
            (key !== null && sweptKey !== null && sweptKey !== key))
        let id: number
        let outcome: SavedPostResult['outcome']
        if (sweptId !== undefined && !shared) {
          id = sweptId
          outcome = mergeInto(sweptId, made, key, own, now) ? 'merged' : 'unchanged'
        } else {
          // The post keeps the key it was saved with when this one gives none.
          const postKeyOf = key ?? own?.postKey ?? null
          const sourceKey = postKey(parsed.data.link, postKeyOf)
          if (sourceKey === null) return refused('link-too-long', ['link'])
          if (own !== undefined && own.sourceKey !== sourceKey) {
            db.prepare('UPDATE listings SET source_key = ? WHERE id = ?').run(sourceKey, own.id)
          }
          const r = listings.upsertListing({ ...made.candidate, sourceKey }, now)
          id = r.id
          const keyed = db
            .prepare('UPDATE listings SET post_key = :key WHERE id = :id AND post_key IS NOT :key')
            .run({ key: postKeyOf, id })
          const marked = [
            r.change !== 'new' && Number(keyed.changes) > 0,
            keepSameAsOf(r.id, made.sameAs),
            made.reunited && markOnce(r.id, now),
          ].some(Boolean)
          outcome = r.change === 'new' ? 'saved' : r.change === 'updated' || marked ? 'updated' : 'unchanged'
        }
        return {
          outcome,
          id,
          code: null,
          fields: [],
          wanted: {},
          kind: made.candidate.kind ?? null,
          sameAs: made.sameAs === null ? null : 'not-found',
          pairs: 0,
          matches: [],
        }
      })
    } catch (error) {
      return refused(error instanceof z.ZodError ? 'invalid' : 'save-error')
    }
  }

  /** Each link a save sends, with the keys sent for it. */
  const keysSent = (inputs: readonly unknown[]): Map<string, Set<string>> => {
    const sent = new Map<string, Set<string>>()
    for (const input of inputs) {
      const parsed = SavedPostInput.safeParse(input)
      const link = parsed.success ? postKey(parsed.data.link) : null
      if (!parsed.success || link === null || !parsed.data.key) continue
      sent.set(link, (sent.get(link) ?? new Set()).add(parsed.data.key))
    }
    return sent
  }

  return {
    /**
     * Saves a batch of posts at `now`, each through the same checks and in its own transaction,
     * and answers one result per post in the order given. Then every sameAs not linked yet is
     * linked to the record it names, if it is held now, whatever order the two came in. Searching
     * them is the caller's, once for the whole batch.
     */
    savePosts(inputs: readonly unknown[], now: string): SavedPostResult[] {
      Instant.parse(now)
      const swept = sweptLinks()
      const sent = keysSent(inputs)
      const results = inputs.map((input) => saveOne(input, now, swept, sent))
      // A post saved before at another of the dog's links goes into the list's listing too.
      foldSavedCopies(db)
      if (!results.some((r) => r.sameAs !== null)) return results
      resolveSameAs(db)
      const named = namesOf(db)
      return results.map((r, i) => {
        if (r.sameAs === null) return r
        const sameAs = (inputs[i] as { sameAs: string }).sameAs
        return { ...r, sameAs: named(sameAs) === undefined ? 'not-found' : 'linked' }
      })
    },

    /**
     * What the searches say about saved posts now: for a lost post, how many likely pairs it has;
     * for any other, each missing dog it was scored against, with the band.
     */
    searchResults(results: SavedPostResult[]): SavedPostResult[] {
      const pairs = db.prepare('SELECT COUNT(*) AS n FROM pairs WHERE lost_listing_id = ?')
      const matches = db.prepare(
        `SELECT m.dog_id, m.band, m.set_aside_reason FROM matches m JOIN dogs d ON d.id = m.dog_id
         WHERE m.listing_id = ? AND d.status = 'missing' ORDER BY m.score DESC, m.dog_id`,
      )
      const kinds = db.prepare(`SELECT ${KIND_SQL} AS kind FROM listings WHERE id = ?`)
      return results.map((r) => {
        if (r.id === null) return r
        const kind = ListingKind.parse((kinds.get(r.id) as Row).kind)
        if (kind === 'lost') return { ...r, kind, pairs: Number((pairs.get(r.id) as Row).n) }
        return {
          ...r,
          kind,
          matches: (matches.all(r.id) as Row[]).map((m) => ({
            dogId: Number(m.dog_id),
            band: Band.parse(m.band),
            setAside: m.set_aside_reason !== null,
          })),
        }
      })
    },

    /**
     * Marks a saved post reunited at `now` (ADR-0009 point 6): it leaves every search, and its
     * pairs and matches go with it. A post marked before keeps its first mark. Null when no saved
     * post has this id.
     */
    markReunited(id: number, now: string): Listing | null {
      Instant.parse(now)
      return transaction(db, () => {
        const set = db
          .prepare('UPDATE listings SET reunited_at = COALESCE(reunited_at, ?) WHERE id = ? AND source_id = ?')
          .run(now, id, SAVED_POSTS_SOURCE)
        if (Number(set.changes) === 0) return null
        dropSearches(id)
        return listingFromRow(db.prepare('SELECT * FROM listings WHERE id = ?').get(id) as Row)
      })
    },

    /**
     * Deletes a saved post, and its pairs and matches with it. Its verdicts and print go to a
     * listing of the same dog that stays, as on a merge or the prune (`keepWhatStays`). A post that
     * went into a listing a list read is taken out of it: its words, its key and its sameAs go, and
     * the listing stays. False when no saved post has this id and no post went into that listing.
     */
    deletePost(id: number): boolean {
      return transaction(db, () => {
        const saved = db.prepare('SELECT 1 FROM listings WHERE id = ? AND source_id = ?').get(id, SAVED_POSTS_SOURCE)
        if (saved !== undefined) {
          keepWhatStays(db, [id], sameDogOf(db))
          return Number(db.prepare('DELETE FROM listings WHERE id = ?').run(id).changes) > 0
        }
        const out = db.prepare(`UPDATE listings SET ${TAKE_OUT} WHERE id = ? AND saved_words IS NOT NULL`).run(id)
        return Number(out.changes) > 0
      })
    },
  }
}
