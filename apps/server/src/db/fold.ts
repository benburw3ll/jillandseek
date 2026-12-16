import type { DatabaseSync } from 'node:sqlite'
import type { Row } from './rows.ts'

// One dog held twice, folded into one listing (#101, #102). Before a listing is deleted while
// another listing of the same dog stays (a saved copy merged into a list's listing, a dog the
// adoptable list held alone moved to the stray list's, a twin past its line), what someone saw
// and what was read from its photo move to the listing that stays: when a saved twin is deleted
// too. It runs inside the caller's transaction.

/** The photos a listing shows, as `photosOf` gives them: its own, or with none, its adoptable card's. */
export const shownPhotos = (t: string) =>
  `CASE WHEN ${t}.photo_urls = '[]' AND ${t}.adoptable_photo IS NOT NULL THEN json_array(${t}.adoptable_photo) ELSE ${t}.photo_urls END`

/**
 * Moves `from`'s verdicts to `to`, the newer of two on one pair kept, and its print when it is a
 * print of the first photo `to` shows and `to` has none. `from` is deleted next.
 */
export function foldInto(db: DatabaseSync, from: number, to: number): void {
  if (from === to) return
  const held = db
    .prepare(
      'SELECT lost_listing_id, listing_id, decided_at FROM pair_verdicts WHERE lost_listing_id = :id OR listing_id = :id',
    )
    .all({ id: from }) as Row[]
  const at = db.prepare('SELECT decided_at FROM pair_verdicts WHERE lost_listing_id = ? AND listing_id = ?')
  const drop = db.prepare('DELETE FROM pair_verdicts WHERE lost_listing_id = ? AND listing_id = ?')
  const move = db.prepare(
    'UPDATE pair_verdicts SET lost_listing_id = ?, listing_id = ? WHERE lost_listing_id = ? AND listing_id = ?',
  )
  for (const v of held) {
    const [lost, other] = [Number(v.lost_listing_id), Number(v.listing_id)]
    const [toLost, toOther] = [lost === from ? to : lost, other === from ? to : other]
    const there = at.get(toLost, toOther) as Row | undefined
    if (toLost === toOther || (there !== undefined && String(there.decided_at) >= String(v.decided_at))) {
      drop.run(lost, other)
      continue
    }
    if (there !== undefined) drop.run(toLost, toOther)
    move.run(toLost, toOther, lost, other)
  }
  db.prepare(
    `UPDATE photo_prints SET listing_id = :to WHERE listing_id = :from
       AND NOT EXISTS (SELECT 1 FROM photo_prints WHERE listing_id = :to)
       AND (SELECT json_extract(${shownPhotos('l')}, '$[0]') FROM listings l WHERE l.id = :from)
         = (SELECT json_extract(${shownPhotos('l')}, '$[0]') FROM listings l WHERE l.id = :to)`,
  ).run({ from, to })
}

/**
 * For each listing about to go whose dog another listing still holds (#101), its verdicts and its
 * print move to that one (`foldInto`): the dog is still searched, and what someone saw stays.
 * `sameDog` is `sameDogOf` taken before anything is deleted. Runs inside the caller's transaction.
 */
export function keepWhatStays(db: DatabaseSync, going: readonly number[], sameDog: (id: number) => number): void {
  if (going.length === 0) return
  const goes = new Set(going)
  const stays = new Map<number, number>()
  for (const r of db.prepare('SELECT id FROM listings ORDER BY id').all() as Row[]) {
    const id = Number(r.id)
    if (!goes.has(id) && !stays.has(sameDog(id))) stays.set(sameDog(id), id)
  }
  for (const id of going) {
    const to = stays.get(sameDog(id))
    if (to !== undefined) foldInto(db, id, to)
  }
}
