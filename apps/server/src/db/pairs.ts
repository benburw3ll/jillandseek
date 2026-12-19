import type { DatabaseSync } from 'node:sqlite'
import {
  byUrgency,
  type HeldDog,
  HeldPairList,
  heldOf,
  Instant,
  keepsPair,
  type Listing,
  type ListPage,
  MAX_HELD_DOGS_LISTED,
  MAX_LOST_POSTS_LISTED,
  onTwoSites,
  Pair,
  type PairedListings,
  PairList,
  PairRun,
  scorePair,
  type VerdictCounts,
  verdictRank,
} from '@jillandseek/core'
import { KIND_SQL, listingFromRow } from './listings.ts'
import { foldSavedCopies, resolveSameAs, sameDogOf } from './posts.ts'
import { json, type Row, transaction } from './rows.ts'
import { verdictsOf } from './verdicts.ts'

// The pairs table and the last pairing run (ADR-0008): every lost post still at its source, and
// not known to be another animal, scored against every listing of another kind. Only a likely
// pair is stored. Each lost post is paired in its own transaction, so one that fails keeps its
// last pairs and never stops the others. Deleting either listing deletes the pair (ON DELETE
// CASCADE), so the listings' deletion line covers pairs.

/**
 * The lost posts that are searched. A listing of kind `unknown` is never one (ADR-0008 point 10),
 * and a saved post marked reunited is off every search (ADR-0009 point 6).
 */
const LOST_POSTS = "kind = 'lost' AND gone_at IS NULL AND species != 'other' AND reunited_at IS NULL"
/** The listings a lost post is searched against: every kind but `lost`, gone or not, but never a reunited one. */
const OTHERS = "kind != 'lost' AND reunited_at IS NULL"

export type PairingResult = {
  /** Lost posts searched, the failed ones included. */
  lostPosts: number
  /** Scorings done, a failed lost post's included. */
  compared: number
  /** Pairs stored. */
  kept: number
  /** Lost posts whose pairing failed: each keeps its last pairs. */
  failed: number
}

/** What `listPairs` is asked for: see there. */
export type PairListOptions = { crossSite?: boolean; ruledOut?: boolean; page?: number; post?: number }

/** What `listHeldPairs` is asked for: see there. */
export type HeldListOptions = { ruledOut?: boolean; page?: number; dog?: number }

/** The listings that may be held dogs (#105): `heldOf` reads which are, by the kind a listing reads as. */
const MAY_BE_HELD = `${KIND_SQL} IN ('shelter-stray', 'found') AND gone_at IS NULL AND reunited_at IS NULL AND species != 'other'`

/**
 * One page of `groups`, `per` to a page: the page that holds the group at `holding` when it is
 * listed (0 up), else page `page` from 1, kept to the pages there are.
 */
function pageOf<T>(groups: readonly T[], per: number, page: number | undefined, holding: number) {
  const of = Math.max(1, Math.ceil(groups.length / per))
  const at = holding >= 0 ? Math.floor(holding / per) + 1 : Math.min(Math.max(1, Math.trunc(page ?? 1)), of)
  return { page: { at, of } satisfies ListPage, shown: groups.slice((at - 1) * per, at * per) }
}

/** The pairs listed, by verdict, counted once a pair between two dogs: `live` is the ones not ruled out. */
function tally(items: readonly PairedListings[]): { verdicts: VerdictCounts; live: PairedListings[] } {
  const verdicts = { ruledOut: 0, maybe: 0, likely: 0 }
  const live: PairedListings[] = []
  for (const item of items) {
    const verdict = item.verdict?.verdict
    if (verdict === 'not-it') {
      verdicts.ruledOut++
      continue
    }
    if (verdict === 'maybe') verdicts.maybe++
    if (verdict === 'likely') verdicts.likely++
    live.push(item)
  }
  return { verdicts, live }
}

export function pairFromRow(row: Row): Pair {
  return Pair.parse({
    lostListingId: row.lost_listing_id,
    listingId: row.listing_id,
    score: row.score,
    band: row.band,
    reasons: json(row.reasons),
    computedAt: row.computed_at,
  })
}

export function pairsRepository(db: DatabaseSync) {
  const count = (where: string) =>
    Number((db.prepare(`SELECT COUNT(*) AS n FROM listings WHERE ${where}`).get() as { n: number }).n)

  /**
   * Every stored pair with both its listings and its verdict (ADR-0012), by verdict, likely, maybe,
   * not compared, then ruled out, best first within one.
   */
  const rankedPairs = (sameDog: (id: number) => number): PairedListings[] => {
    const pairs = (
      db.prepare('SELECT * FROM pairs ORDER BY score DESC, lost_listing_id, listing_id').all() as Row[]
    ).map(pairFromRow)
    const ids = [...new Set(pairs.flatMap((p) => [p.lostListingId, p.listingId]))]
    const listings = new Map<number, Listing>(
      (
        db
          .prepare('SELECT * FROM listings WHERE id IN (SELECT value FROM json_each(?))')
          .all(JSON.stringify(ids)) as Row[]
      )
        .map(listingFromRow)
        .map((l) => [l.id, l]),
    )
    const verdictOf = verdictsOf(db, sameDog)
    const ranked: PairedListings[] = pairs.flatMap((pair) => {
      const lost = listings.get(pair.lostListingId)
      const listing = listings.get(pair.listingId)
      if (lost === undefined || listing === undefined) return []
      return [{ pair, lost, listing, verdict: verdictOf(lost.id, listing.id) }]
    })
    // A stable sort: within one verdict the pairs stay best first.
    return ranked.sort((a, b) => verdictRank(a.verdict?.verdict) - verdictRank(b.verdict?.verdict))
  }

  /** The pairs with one pair between the same two dogs, the first: a dog posted twice shows once. */
  const once = (items: readonly PairedListings[], sameDog: (id: number) => number) => {
    const seen = new Set<string>()
    return items.filter((i) => {
      const dogs = `${sameDog(i.lost.id)}:${sameDog(i.listing.id)}`
      if (seen.has(dogs)) return false
      seen.add(dogs)
      return true
    })
  }

  const lastRun = (): PairRun | null => {
    const run = db.prepare('SELECT * FROM pair_runs WHERE id = 1').get() as Row | undefined
    return run === undefined
      ? null
      : PairRun.parse({ ranAt: run.ran_at, lostPosts: run.lost_posts, compared: run.compared, kept: run.kept })
  }

  return {
    /**
     * Pairs every lost post at `now`: each lost post's pairs are replaced in its own transaction.
     * Then, in one transaction, the pairs of a lost post that is gone or no longer a lost post are
     * deleted, as is every pair whose other listing has become a lost post, and the run is written.
     */
    pairLostListings(now: string): PairingResult {
      Instant.parse(now)
      // A sweep may have read a dog a post was saved for (#105), or the record an older sameAs
      // names: the post goes into the list's listing, and the sameAs is linked, before the pairing.
      foldSavedCopies(db)
      resolveSameAs(db)
      const lostRows = db.prepare(`SELECT * FROM listings WHERE ${LOST_POSTS} ORDER BY id`).all() as Row[]
      const others = (db.prepare(`SELECT * FROM listings WHERE ${OTHERS} ORDER BY id`).all() as Row[]).map(
        listingFromRow,
      )
      const remove = db.prepare('DELETE FROM pairs WHERE lost_listing_id = ?')
      const insert = db.prepare(
        `INSERT INTO pairs (lost_listing_id, listing_id, score, band, reasons, computed_at)
         VALUES (:lost_listing_id, :listing_id, :score, :band, :reasons, :computed_at)`,
      )
      const result: PairingResult = { lostPosts: lostRows.length, compared: 0, kept: 0, failed: 0 }
      // Two posts of one dog, posted twice, are never a pair (a saved post's `sameAs`).
      const sameDog = sameDogOf(db)
      for (const row of lostRows) {
        try {
          result.kept += transaction(db, () => {
            const lost = listingFromRow(row)
            remove.run(lost.id)
            let kept = 0
            for (const other of others) {
              if (sameDog(other.id) === sameDog(lost.id)) continue
              const s = scorePair(lost, other, now)
              result.compared++
              if (!keepsPair(s)) continue
              const p = Pair.parse({
                lostListingId: lost.id,
                listingId: other.id,
                score: s.score,
                band: s.band,
                reasons: s.reasons,
                computedAt: now,
              })
              insert.run({
                lost_listing_id: p.lostListingId,
                listing_id: p.listingId,
                score: p.score,
                band: p.band,
                reasons: JSON.stringify(p.reasons),
                computed_at: p.computedAt,
              })
              kept++
            }
            return kept
          })
        } catch {
          result.failed++
        }
      }
      const run = PairRun.parse({
        ranAt: now,
        lostPosts: result.lostPosts,
        compared: result.compared,
        kept: result.kept,
      })
      transaction(db, () => {
        db.prepare('DELETE FROM pairs WHERE lost_listing_id NOT IN (SELECT value FROM json_each(?))').run(
          JSON.stringify(lostRows.map((r) => Number(r.id))),
        )
        db.prepare(
          "DELETE FROM pairs WHERE listing_id IN (SELECT id FROM listings WHERE kind = 'lost' OR reunited_at IS NOT NULL)",
        ).run()
        db.prepare(
          `INSERT INTO pair_runs (id, ran_at, lost_posts, compared, kept)
           VALUES (1, :ran_at, :lost_posts, :compared, :kept)
           ON CONFLICT (id) DO UPDATE SET ran_at = excluded.ran_at, lost_posts = excluded.lost_posts,
             compared = excluded.compared, kept = excluded.kept`,
        ).run({ ran_at: run.ranAt, lost_posts: run.lostPosts, compared: run.compared, kept: run.kept })
      })
      return result
    },

    /**
     * One page of the pairs, each with both its listings and its verdict (ADR-0012), grouped by lost
     * post. A lost post's pairs come by verdict, likely, maybe, then not compared, best first within
     * one, and the lost posts in the order of their first pair. A page holds
     * `MAX_LOST_POSTS_LISTED` lost posts, each with all its pairs. A dog posted twice shows once: of
     * the pairs between the same two dogs only the first is listed. A ruled-out pair shows only with
     * `ruledOut`, last. `crossSite` keeps only pairs whose two links are on different sites, the ones
     * nobody has put together yet. `post` asks for the page that holds that lost post, when it is
     * listed. Then what is held, counted as the pairs show before a switch or a page cuts them, and
     * the last run, or null before the first.
     */
    listPairs(options: PairListOptions = {}): PairList {
      const sameDog = sameDogOf(db)
      const ranked = rankedPairs(sameDog)
      // What is held, counted from the pairs as they show: one pair between two dogs, a ruled-out
      // one apart.
      const { verdicts, live } = tally(once(ranked, sameDog))
      const shown = once(
        ranked.filter(
          (i) =>
            (options.ruledOut || i.verdict?.verdict !== 'not-it') &&
            (!options.crossSite || onTwoSites(i.lost.url, i.listing.url)),
        ),
        sameDog,
      )
      const groups = new Map<number, PairedListings[]>()
      for (const item of shown) groups.set(item.lost.id, [...(groups.get(item.lost.id) ?? []), item])
      const all = [...groups.values()]
      const holding = options.post === undefined ? -1 : all.findIndex((g) => g[0]?.lost.id === options.post)
      const { page, shown: onPage } = pageOf(all, MAX_LOST_POSTS_LISTED, options.page, holding)
      return PairList.parse({
        items: onPage.flat(),
        counts: {
          lostPosts: count(LOST_POSTS),
          others: count(OTHERS),
          pairs: live.length,
          pairedLostPosts: new Set(live.map((i) => i.lost.id)).size,
        },
        lastRun: lastRun(),
        verdicts,
        page,
      })
    },

    /**
     * One page of the pairs by held dog (#105): each dog a pound, a shelter, the police or a vet
     * holds now (`heldOf`, at `now`), with the lost posts it was paired with, in the order and
     * with the verdicts of `listPairs`, the most urgent dog first (`byUrgency`), `MAX_HELD_DOGS_LISTED`
     * dogs to a page. A dog held twice is one dog, shown by the listing its pound's own list holds,
     * else its oldest, and its row holds the pairs of every listing of it; a lost dog posted twice
     * shows once in a row. A ruled-out pair shows only with `ruledOut`, and a dog with no other
     * pair has no row. `dog` asks for the page that holds that held listing. Scores and bands are
     * the pairs' own (ADR-0008).
     */
    listHeldPairs(now: string, options: HeldListOptions = {}): HeldPairList {
      Instant.parse(now)
      const sameDog = sameDogOf(db)
      const dogs = new Map<number, HeldDog>()
      for (const row of db.prepare(`SELECT * FROM listings WHERE ${MAY_BE_HELD} ORDER BY id`).all() as Row[]) {
        const listing = listingFromRow(row)
        const held = heldOf(listing, now)
        if (held === null) continue
        const dog = sameDog(listing.id)
        const before = dogs.get(dog)
        // The pound's own listing of the dog shows it; else the oldest, which came first.
        if (before === undefined || (before.heldBy !== 'its-source' && held.heldBy === 'its-source')) {
          dogs.set(dog, { listing, ...held })
        }
      }
      const ranked = rankedPairs(sameDog).filter((i) => dogs.has(sameDog(i.listing.id)))
      const { verdicts, live } = tally(once(ranked, sameDog))
      const shown = once(
        ranked.filter((i) => options.ruledOut || i.verdict?.verdict !== 'not-it'),
        sameDog,
      )
      const rows = new Map<number, { held: HeldDog; pairs: PairedListings[] }>()
      for (const item of shown) {
        const dog = sameDog(item.listing.id)
        const row = rows.get(dog) ?? { held: dogs.get(dog) as HeldDog, pairs: [] }
        row.pairs.push(item)
        rows.set(dog, row)
      }
      const ordered = [...rows.values()].sort(byUrgency)
      const holding = options.dog === undefined ? -1 : ordered.findIndex((r) => r.held.listing.id === options.dog)
      const { page, shown: onPage } = pageOf(ordered, MAX_HELD_DOGS_LISTED, options.page, holding)
      return HeldPairList.parse({
        by: 'held',
        rows: onPage,
        counts: {
          held: dogs.size,
          heldPaired: new Set(live.map((i) => sameDog(i.listing.id))).size,
          lostPosts: count(LOST_POSTS),
          pairs: live.length,
        },
        lastRun: lastRun(),
        verdicts,
        page,
      })
    },
  }
}
