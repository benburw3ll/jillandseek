import type { DatabaseSync } from 'node:sqlite'
import {
  Instant,
  keepsPair,
  MAX_LOST_POSTS_LISTED,
  Pair,
  type PairedListings,
  PairList,
  PairRun,
  scorePair,
} from '@jillandseek/core'
import { listingFromRow } from './listings.ts'
import { countRows, json, type Row, transaction } from './rows.ts'

// The pairs table and the last pairing run (ADR-0008): every lost post still at its source, and
// not known to be another animal, scored against every listing of another kind. Only a likely
// pair is stored. Each lost post is paired in its own transaction, so one that fails keeps its
// last pairs and never stops the others. Deleting either listing deletes the pair (ON DELETE
// CASCADE), so the listings' deletion line covers pairs.

/** The lost posts that are searched. A listing of kind `unknown` is never one (ADR-0008 point 10). */
const LOST_POSTS = "kind = 'lost' AND gone_at IS NULL AND species != 'other'"
/** The listings a lost post is searched against: every kind but `lost`, gone or not. */
const OTHERS = "kind != 'lost'"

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

  return {
    /**
     * Pairs every lost post at `now`: each lost post's pairs are replaced in its own transaction.
     * Then, in one transaction, the pairs of a lost post that is gone or no longer a lost post are
     * deleted, as is every pair whose other listing has become a lost post, and the run is written.
     */
    pairLostListings(now: string): PairingResult {
      Instant.parse(now)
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
      for (const row of lostRows) {
        try {
          result.kept += transaction(db, () => {
            const lost = listingFromRow(row)
            remove.run(lost.id)
            let kept = 0
            for (const other of others) {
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
        db.prepare("DELETE FROM pairs WHERE listing_id IN (SELECT id FROM listings WHERE kind = 'lost')").run()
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
     * Every pair of the `MAX_LOST_POSTS_LISTED` lost posts with the best pairs, each with both
     * its listings, grouped by lost post: the lost posts ordered by their best pair, each one's
     * pairs best first. The cap is by lost post, so no lost post's pairs are cut off part-way.
     * Then what is held right now, and the last run, or null before the first.
     */
    listPairs(): PairList {
      const pairs = (
        db
          .prepare(
            `WITH shown AS (
               SELECT lost_listing_id, MAX(score) AS best FROM pairs GROUP BY lost_listing_id
               ORDER BY best DESC, lost_listing_id LIMIT ?
             )
             SELECT pairs.* FROM pairs JOIN shown USING (lost_listing_id)
             ORDER BY shown.best DESC, pairs.lost_listing_id, pairs.score DESC, pairs.listing_id`,
          )
          .all(MAX_LOST_POSTS_LISTED) as Row[]
      ).map(pairFromRow)
      const ids = [...new Set(pairs.flatMap((p) => [p.lostListingId, p.listingId]))]
      const listings = new Map(
        (
          db
            .prepare('SELECT * FROM listings WHERE id IN (SELECT value FROM json_each(?))')
            .all(JSON.stringify(ids)) as Row[]
        )
          .map(listingFromRow)
          .map((l) => [l.id, l]),
      )
      const items = pairs.flatMap((pair): PairedListings[] => {
        const lost = listings.get(pair.lostListingId)
        const listing = listings.get(pair.listingId)
        return lost === undefined || listing === undefined ? [] : [{ pair, lost, listing }]
      })
      const run = db.prepare('SELECT * FROM pair_runs WHERE id = 1').get() as Row | undefined
      return PairList.parse({
        items,
        counts: {
          lostPosts: count(LOST_POSTS),
          others: count(OTHERS),
          pairs: countRows(db, 'pairs'),
          pairedLostPosts: Number(
            (db.prepare('SELECT COUNT(DISTINCT lost_listing_id) AS n FROM pairs').get() as { n: number }).n,
          ),
        },
        lastRun:
          run === undefined
            ? null
            : { ranAt: run.ran_at, lostPosts: run.lost_posts, compared: run.compared, kept: run.kept },
      })
    },
  }
}
