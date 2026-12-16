import { type HeldDog, type HeldRow, type Keeper, mayHaveLeft, shortestHoldLine } from '@jillandseek/core'
import { type BoardRow, CANDIDATES_SHOWN, onAnotherSite } from './sheetRows.ts'

// The contact sheet by dog held now (#105), worked out from `GET /api/pairs?by=held` with no
// clock and no network: one row per dog a pound holds, the most urgent first, the dog first and
// then the lost posts that might be it, by verdict and best first. A pound's hold has no end date
// on its list, so a row says how long the dog has been held and never how long it has left.

/** How urgent a held dog is: `adopter`, an adopter is waiting; `adoptable`, on the adoptable list, an adopter may be. */
export type Urgency = 'adopter' | 'adoptable' | null

/**
 * One held dog, its lost posts (six, or all of them once `expanded` holds the dog), how many more,
 * and how urgent it is.
 */
export type HeldSheetRow = BoardRow & { held: HeldDog; urgency: Urgency }

/**
 * One row per held dog, in the answer's order, which puts the most urgent dog first, each with
 * its lost posts best first. With `elsewhereOnly`, a row keeps only the lost posts on another
 * site than the held dog's, and a row left with none is not shown.
 */
export function heldRows(
  rows: readonly HeldRow[],
  elsewhereOnly = false,
  expanded: ReadonlySet<number> = new Set(),
): HeldSheetRow[] {
  const out: HeldSheetRow[] = []
  for (const { held, pairs } of rows) {
    const all = pairs.map((p) => ({ ...p, elsewhere: onAnotherSite(p.lost, p.listing) }))
    const kept = elsewhereOnly ? all.filter((c) => c.elsewhere) : all
    if (kept.length === 0) continue
    const adoptable = held.listing.adoptable ?? null
    const shown = expanded.has(held.listing.id) ? kept.length : CANDIDATES_SHOWN
    out.push({
      held,
      head: held.listing,
      candidates: kept.slice(0, shown),
      more: Math.max(0, kept.length - shown),
      urgency: adoptable === null ? null : adoptable.pending ? 'adopter' : 'adoptable',
    })
  }
  return out
}

const KEEPER_WORDS: Record<Keeper, string> = {
  pound: 'a pound',
  shelter: 'a shelter',
  police: 'the police',
  vet: 'a vet',
}

/** Who has the dog, as a found post's words say: "a pound has it". */
const HAS_IT: Record<Keeper, string> = {
  pound: 'a pound has it',
  shelter: 'a shelter has it',
  police: 'the police have it',
  vet: 'a vet has it',
}

const days = (n: number) => (n === 1 ? '1 day' : `${n} days`)

/** What a row says of an adopter, when the dog is on its pound's adoptable list (#102). */
export const URGENCY_WORDS: Record<Exclude<Urgency, null>, string> = {
  adopter: 'An adopter is waiting.',
  adoptable: 'An adopter may be waiting.',
}

/**
 * What a held dog's row says of it: how long it has been held and by whom, or for a found post
 * that may have left (`mayHaveLeft`), how long ago it was posted instead. `sourceName` is the
 * name of the list the dog is on: a pound's own, or the site of a found post.
 */
export function heldLine(held: HeldDog, sourceName: string): string {
  if (held.heldBy === 'its-source') {
    if (held.daysHeld === null) return `Held at ${sourceName}, since a day not given`
    if (held.daysHeld === 0) return `Taken in today at ${sourceName}`
    return `Held ${days(held.daysHeld)} at ${sourceName}`
  }
  if (mayHaveLeft(held)) {
    return `Its post on ${sourceName} says ${HAS_IT[held.heldBy]}. Posted ${held.daysHeld} days ago, so it may have left`
  }
  const who = KEEPER_WORDS[held.heldBy]
  const since = held.daysHeld === null ? 'found on a day not given' : `found ${days(held.daysHeld)} ago`
  return `With ${who}, its post on ${sourceName} says: ${since}`
}

/**
 * Every line a held dog's row says, in order: how long and by whom, the law's shortest hold once
 * the days reach it, and an adopter when one is or may be waiting. Never how long it has left.
 */
export function heldLines(row: Pick<HeldSheetRow, 'held' | 'urgency'>, sourceName: string): string[] {
  const hold = shortestHoldLine(row.held)
  return [
    heldLine(row.held, sourceName),
    ...(hold === null ? [] : [hold]),
    ...(row.urgency === null ? [] : [URGENCY_WORDS[row.urgency]]),
  ]
}
