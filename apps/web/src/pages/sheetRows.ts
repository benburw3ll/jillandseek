import { type Listing, onTwoSites, type PairedListings } from '@jillandseek/core'

// The contact sheet's rows (#99), worked out from the pairs' answer with no clock and no network:
// one row per lost post, its candidates best first, and which of them are on another site. The
// sheet by held dog (#105, `heldRows.ts`) has rows of the same shape, the other way round, and the
// moves between candidates below serve both.

/** The most candidates one row shows. The Lost posts page shows the rest. */
export const CANDIDATES_SHOWN = 6

/**
 * Whether two listings are on different sites: their addresses' hosts differ. A pair split across
 * two sites is the one nobody has put together yet (ADR-0010).
 */
export function onAnotherSite(a: Pick<Listing, 'url'>, b: Pick<Listing, 'url'>): boolean {
  return onTwoSites(a.url, b.url)
}

/** A pair as the sheet shows it: the two listings, and whether the candidate is on another site. */
export type Candidate = PairedListings & { elsewhere: boolean }

/** A row of the sheet either way round: the listing it is about, and its candidates. */
export type BoardRow = { head: Listing; candidates: Candidate[]; more: number }

/** One lost post, its candidates best first (at most six), and how many more it has. */
export type SheetRow = BoardRow & { lost: Listing }

/**
 * One row per lost post, in the answer's order, which puts the lost post with the best pair
 * first, each with its candidates best first. With `elsewhereOnly`, a row keeps only its
 * candidates on another site, and a row left with none is not shown.
 */
export function sheetRows(items: readonly PairedListings[], elsewhereOnly = false): SheetRow[] {
  const groups = new Map<number, { lost: Listing; all: Candidate[] }>()
  for (const item of items) {
    const candidate = { ...item, elsewhere: onAnotherSite(item.lost, item.listing) }
    const group = groups.get(item.lost.id)
    if (group === undefined) groups.set(item.lost.id, { lost: item.lost, all: [candidate] })
    else group.all.push(candidate)
  }
  const rows: SheetRow[] = []
  for (const { lost, all } of groups.values()) {
    const kept = elsewhereOnly ? all.filter((c) => c.elsewhere) : all
    if (kept.length === 0) continue
    rows.push({
      lost,
      head: lost,
      candidates: kept.slice(0, CANDIDATES_SHOWN),
      more: Math.max(0, kept.length - CANDIDATES_SHOWN),
    })
  }
  return rows
}

/** Where the open candidate is: its row and its place in the row. */
export type At = { row: number; col: number }

/**
 * Where an arrow key moves the open candidate: left and right along the row and on into the row
 * before or after, up and down to the same place in the row above or below. Null at an edge, or
 * for any other key.
 */
export function step(rows: readonly { candidates: readonly unknown[] }[], at: At, key: string): At | null {
  const length = (row: number) => rows[row]?.candidates.length ?? 0
  const last = rows.length - 1
  switch (key) {
    case 'ArrowRight':
      if (at.col + 1 < length(at.row)) return { row: at.row, col: at.col + 1 }
      return at.row < last ? { row: at.row + 1, col: 0 } : null
    case 'ArrowLeft':
      if (at.col > 0) return { row: at.row, col: at.col - 1 }
      return at.row > 0 ? { row: at.row - 1, col: length(at.row - 1) - 1 } : null
    case 'ArrowDown':
      return at.row < last ? { row: at.row + 1, col: Math.min(at.col, length(at.row + 1) - 1) } : null
    case 'ArrowUp':
      return at.row > 0 ? { row: at.row - 1, col: Math.min(at.col, length(at.row - 1) - 1) } : null
    default:
      return null
  }
}

/** One candidate, by its two listings: it keeps its name when rows change around it. */
export type CandidateKey = { lost: number; listing: number }

/** Rows of candidates, either way round. */
type Rows = readonly { candidates: readonly PairedListings[] }[]

/** The candidate at a place in the rows, or null. */
export function keyAt(rows: Rows, at: At | null): CandidateKey | null {
  const candidate = at === null ? undefined : rows[at.row]?.candidates[at.col]
  return candidate ? { lost: candidate.lost.id, listing: candidate.listing.id } : null
}

/** Where a candidate is in the rows, or null when it isn't shown. */
export function atOf(rows: Rows, key: CandidateKey | null): At | null {
  if (key === null) return null
  for (const [row, r] of rows.entries()) {
    const col = r.candidates.findIndex((c) => c.lost.id === key.lost && c.listing.id === key.listing)
    if (col >= 0) return { row, col }
  }
  return null
}

/** The candidate to go on to when the one at `at` leaves: the next one, or else the one before. */
export function nextAfter(rows: Rows, at: At): CandidateKey | null {
  return keyAt(rows, step(rows, at, 'ArrowRight') ?? step(rows, at, 'ArrowLeft'))
}
